import {
  CollectorStateSchema,
  NotificationConsentStateSchema,
} from "@account-book/contracts";
import type {
  AccessScope,
  NotificationAccessPort,
} from "./notification-access";
import {
  CaptureSnapshotSchema,
  type CapturePort,
  type CaptureSnapshot,
} from "./android-capture";
import { NotificationDelivery } from "./notification-delivery";
import { NotificationUploader, type UploadApi } from "./notification-uploader";

type Api = {
  collectorState(): Promise<unknown>;
  notificationConsent(): Promise<unknown>;
};
type State = Readonly<{
  phase: "stopped" | "stopping" | "checking" | "running" | "error";
  result: CaptureSnapshot | null;
  notice: string | null;
  stored?: number;
  recovery?: "residence";
}>;
/** 설정 화면 안에서만 판독한다. 상태 조회가 실패하면 짧은 네이티브 허용을 갱신하지 않는다. */
export class CollectionRuntime {
  readonly syntheticOnly = true;
  private state: State = { phase: "stopped", result: null, notice: null };
  private listeners = new Set<() => void>();
  private run = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private scope: AccessScope | null = null;
  private nativeEpoch = -1;
  private readonly uploader?: NotificationUploader;
  private authority: {
    collectorVersion: number;
    consentVersion: number;
  } | null = null;
  /** @param getScope 현재 로그인 경계 @param api 기존 인증 API @param access OS 상태 @param native 메모리 판독 경계 */
  constructor(
    private readonly getScope: () => AccessScope | null,
    private readonly api: Api,
    private readonly access: Pick<NotificationAccessPort, "getStatus">,
    private readonly native: CapturePort,
    upload?: UploadApi,
  ) {
    if (upload) this.uploader = new NotificationUploader(upload);
  }
  snapshot = (): State => this.state;
  /** 현재 실행에 묶인 수동 전달 창구만 제공한다. 자료 조회나 전송을 자동으로 시작하지 않는다. */
  delivery(): NotificationDelivery | null {
    const run = this.run;
    if (this.state.phase !== "running" || !this.current(run)) return null;
    return new NotificationDelivery(
      this.native,
      this.nativeEpoch,
      () => this.current(run) && this.state.phase === "running",
    );
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  /** 팝업을 열 당시 계정/실행 경계를 캡처하여 오래된 확인 버튼의 재시작을 막는다. */
  prepareStart(): () => Promise<void> {
    const scope = this.getScope();
    const run = this.run;
    return async () => {
      if (run === this.run && scope && this.sameScope(scope))
        await this.start();
    };
  }
  /** 명시적 사용자 확인 후 호출. 설정/동의의 허용만으로는 실행하지 않는다. */
  async start(): Promise<void> {
    if (this.state.phase === "running" || this.state.phase === "checking")
      return;
    const scope = this.getScope();
    if (!scope) return;
    this.scope = { ...scope };
    const run = ++this.run;
    this.publish({ phase: "checking", result: null, notice: null });
    try {
      const nativeEpoch = await this.bounded(this.native.begin());
      if (!this.current(run)) return;
      this.nativeEpoch = nativeEpoch;
      await this.verify(run);
    } catch {
      if (run === this.run) await this.fail();
    }
  }
  /** 즉시 화면 자료를 지우고 네이티브 세대를 폐기한다. 실패해도 5초 허용 기한은 연장하지 않는다. */
  async stop(): Promise<void> {
    const run = ++this.run;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.scope = null;
    this.authority = null;
    this.publish({ phase: "stopping", result: null, notice: null });
    try {
      await this.bounded(this.native.stop());
      if (run === this.run)
        this.publish({ phase: "stopped", result: null, notice: null });
    } catch {
      if (run === this.run)
        this.publish({
          phase: "error",
          result: null,
          notice:
            "중지 확인을 받지 못했어요. 화면을 닫아 주세요. 네이티브 판독 허용은 최대 5초 후 만료돼요.",
        });
    }
  }
  private async verify(run: number): Promise<void> {
    try {
      // Native fixes the deadline before any server request; queued renewals cannot extend it.
      const ticket = await this.bounded(
        this.native.beginVerification(this.nativeEpoch),
      );
      if (!this.current(run)) return;
      const [rawCollector, rawConsent, os] = await this.bounded(
        Promise.all([
          this.api.collectorState(),
          this.api.notificationConsent(),
          this.access.getStatus(),
        ]),
      );
      if (!this.current(run)) return;
      const collector = CollectorStateSchema.parse(rawCollector);
      const consent = NotificationConsentStateSchema.parse(rawConsent);
      if (
        collector.state !== "active_here" ||
        consent.state !== "granted" ||
        !os.available ||
        !os.accessGranted ||
        !os.listenerConnected
      )
        throw new Error("DENIED");
      // 철회 후 재동의 또는 대표 기기 재지정을 기존 실행이 자동 채택하지 않는다.
      if (
        this.authority &&
        (this.authority.collectorVersion !== collector.version ||
          this.authority.consentVersion !== consent.version)
      )
        throw new Error("AUTHORITY_CHANGED");
      if (!(await this.bounded(this.native.renew(this.nativeEpoch, ticket))))
        throw new Error("STOPPED");
      if (!this.current(run)) return;
      const result = CaptureSnapshotSchema.parse(
        await this.bounded(this.native.snapshot()),
      );
      if (!this.current(run)) return;
      if (!result.running) throw new Error("STOPPED");
      const authority = {
        collectorVersion: collector.version,
        consentVersion: consent.version,
      };
      this.authority = authority;
      this.publish({
        phase: "running",
        result,
        notice: this.state.notice,
        stored: this.state.stored ?? 0,
      });
      // Two reads per cycle: at most 42 over a closed 60-second interval, leaving shared-budget headroom.
      this.timer = setTimeout(() => {
        void this.verify(run);
      }, 3000);
      // 전송을 기다리느라 권한 갱신을 막지 않는다. uploader는 단일 진행 요청만 허용한다.
      if (this.uploader) void this.uploadOne(run, authority);
    } catch {
      if (run === this.run) await this.fail();
    }
  }
  private sameScope(scope: AccessScope): boolean {
    const live = this.getScope();
    return (
      !!live &&
      live.origin === scope.origin &&
      live.userId === scope.userId &&
      live.deviceId === scope.deviceId &&
      live.generation === scope.generation
    );
  }
  /** 서버 권한 세대와 로그인/실행이 그대로인 동안만 전송하며 늦은 성공을 표시하지 않는다. */
  private async uploadOne(
    run: number,
    authority: { collectorVersion: number; consentVersion: number },
  ): Promise<void> {
    const delivery = this.delivery();
    if (!delivery || !this.uploader) return;
    const current = () =>
      this.current(run) &&
      this.state.phase === "running" &&
      this.authority?.collectorVersion === authority.collectorVersion &&
      this.authority?.consentVersion === authority.consentVersion;
    const outcome = await this.uploader.sendOne(delivery, authority, current);
    if (!current()) return;
    if (outcome === "saved")
      this.publish({ ...this.state, stored: (this.state.stored ?? 0) + 1 });
    if (outcome === "review-required")
      this.publish({
        ...this.state,
        notice:
          "같은 거래일 수 있는 알림이 있어요. 장부의 ‘중복 확인’에서 확인해 주세요. 합계에는 아직 추가하지 않았어요.",
      });
    if (outcome === "linked")
      this.publish({
        ...this.state,
        notice:
          "동일 거래로 확인한 알림을 기존 기록에 연결했어요. 금액은 한 번만 반영해요.",
      });
    if (
      outcome === "time-setup-required" ||
      outcome === "time-review-required"
    ) {
      const stoppedRun = this.run + 1;
      await this.stop();
      // 중지 실패·새 실행·다른 계정의 화면을 설정 안내로 덮지 않는다.
      if (this.run === stoppedRun && this.state.phase !== "error")
        this.publish({
          phase: "error",
          result: null,
          recovery: "residence",
          notice:
            (outcome === "time-setup-required"
              ? "장부의 거주 기준 시간대를 먼저 설정해 주세요."
              : "거래의 저장 기준 시간을 확인하지 못했어요. 장부 거주 기준을 확인해 주세요.") +
            " 이 알림은 저장되지 않아 판독을 멈췄어요. 설정 후 직접 다시 시작하고, 놓친 내역은 수기로 작성해 주세요. 자동 재전송하지 않아요.",
        });
    }
    if (outcome === "unconfirmed") {
      const stoppedRun = this.run + 1;
      await this.stop();
      if (this.run === stoppedRun && this.state.phase !== "error")
        this.publish({
          phase: "error",
          result: null,
          notice:
            "저장 결과를 확정하지 못해 판독을 멈췄어요. 이미 저장됐을 수도 있으니 장부를 먼저 확인하고, 없는 내역만 수기로 작성해 주세요. 자동 재전송하지 않아요.",
        });
    }
  }
  private current(run: number): boolean {
    if (run !== this.run) return false;
    if (!this.scope || !this.sameScope(this.scope)) {
      void this.stop();
      return false;
    }
    return true;
  }
  private async fail(): Promise<void> {
    const stoppedRun = this.run + 1;
    await this.stop();
    if (stoppedRun !== this.run || this.state.phase === "error") return;
    this.publish({
      phase: "error",
      result: null,
      notice:
        "판독을 중지했어요. 로그인·대표 기기·동의·알림 접근과 서버 연결을 확인한 뒤 다시 시작해 주세요. 구 APK는 재설치가 필요해요.",
    });
  }
  private publish(state: State): void {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }
  private async bounded<T>(operation: Promise<T>): Promise<T> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error("TIMEOUT")), 2500);
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }
}
