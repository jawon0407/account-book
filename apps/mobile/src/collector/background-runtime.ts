import { z } from "zod";
import { CollectorStateSchema, NotificationConsentStateSchema, NOTIFICATION_NOTICE_VERSION } from "@account-book/contracts";
import type { BankPilotSource } from "@account-book/contracts";
import type { AccessScope, NotificationAccessPort } from "./notification-access";
import type { CaptureSnapshot } from "./android-capture";

const checkpoints = {
  waiting:"대상 알림 대기", received:"대상 알림 수신 · 권한 확인 단계",
  content_unavailable:"알림 내용이 비어 있거나 읽을 수 없음", examined:"판독했으나 자동 기록 대상이 아님",
  format_rejected:"입출금 형식 확인 필요", parsed:"입출금 판독 완료",
  sending:"서버 전송 시도", stored:"서버 저장 확인",
} as const;
export const BackgroundSnapshotSchema = z.object({
  running: z.boolean(), parsed: z.number().int().min(0).max(256),
  unrecognized: z.number().int().min(0).max(256), stored: z.number().int().min(0).max(256),
  reason: z.enum(["unsupported_build", "authority_unavailable", "authority_unavailable_after_read", "auth_refresh_required", "listener_disconnected", "capacity_reached",
    "delivery_unconfirmed", "dispatch_failed", "time_setup_required", "time_review_required", "linked", "review", "discarded","pilot_complete","pilot_expired","pilot_format","pilot_closing","pilot_close_unconfirmed"]).nullable(),
  syntheticOnly: z.boolean(),
  stage: z.enum(Object.keys(checkpoints) as [keyof typeof checkpoints, ...(keyof typeof checkpoints)[]]).nullish(),
}).strict();
export type BackgroundNativePort = {
  backgroundCaptureEnabled?: boolean;
  syntheticCaptureOnly?: boolean;
  prepareBackgroundCapture(): Promise<unknown>;
  startBackgroundCapture(origin: string, token: string, userId: string, deviceId: string, collector: number, consent: number, ticket: number, pilotSource: BankPilotSource | null): Promise<unknown>;
  stopBackgroundCapture(): Promise<unknown>;
  backgroundCaptureSnapshot(): Promise<unknown>;
};
const possibleGap = "장부에 빠진 거래가 있을 수 있어요. 확인 후 빠진 거래만 직접 입력해 주세요.";
function stoppedNotice(reason: z.infer<typeof BackgroundSnapshotSchema>["reason"]): string | null {
  switch (reason) {
    case null: return null;
    case "pilot_complete": return "시험 거래 1건을 저장하고 중지했어요. 모바일 장부에서 거래를 확인해 주세요.";
    case "pilot_format": return "첫 입출금 알림의 형식을 확인하지 못해 저장 없이 시험을 중지했어요.";
    case "pilot_close_unconfirmed": return "휴대폰 판독은 중지했지만 서버 종료 확인을 받지 못했어요. 알림 접근을 끄고 시험 장부의 마지막 기록을 확인해 주세요.";
    case "pilot_expired": return "10분 동안 확인된 거래가 없어 시험을 종료했어요. 실사용 저장은 미검증이에요.";
    case "auth_refresh_required": return "로그인 인증을 갱신해야 해서 판독을 중지했어요. 앱에서 로그인 상태를 확인한 후 판독 시작을 다시 눌러 주세요. 빠진 내역은 수기로 보완해 주세요.";
    case "authority_unavailable": return `서버에서 판독 권한을 확인하지 못해 이 알림의 내용을 읽지 않았어요. ${possibleGap}`;
    case "authority_unavailable_after_read": return `알림을 읽은 뒤 서버에서 판독 권한을 다시 확인하지 못해 거래를 전송하지 않았어요. ${possibleGap}`;
    case "listener_disconnected": return "Android와 알림 수집기의 연결이 끊겨 중지했어요.";
    case "delivery_unconfirmed": return "서버 응답을 확인하지 못했어요. 이미 저장됐을 수 있어요. 다시 입력하지 말고 먼저 장부를 새로고침해 확인해 주세요.";
    case "time_setup_required": return "거주 기준이 설정되지 않아 이 알림을 저장하지 못했어요. 거주 기준을 설정한 뒤 장부에 없는 내역만 수기로 작성해 주세요.";
    case "time_review_required": return "거래 날짜와 시각을 확정하지 못해 이 알림을 저장하지 못했어요. 실제 거래 시각을 확인한 뒤 장부에 없는 내역만 수기로 작성해 주세요.";
    default: return "판독이 중지됐어요. 연결과 권한을 확인한 뒤 장부에서 빠진 내역을 확인해 주세요.";
  }
}
export type CaptureUiState = Readonly<{
  phase: "stopped" | "stopping" | "checking" | "running" | "error";
  result: CaptureSnapshot | null; notice: string | null; stored?: number; recovery?: "residence"; checkpoint?: string | undefined;
}>;
export interface CaptureController {
  readonly background?: boolean;
  readonly syntheticOnly?: boolean;
  snapshot(): CaptureUiState;
  subscribe(listener: () => void): () => void;
  prepareStart(pilotSource?: BankPilotSource): () => Promise<void>;
  stop(): Promise<void>;
  stopForCredentialRotation?(): Promise<void>;
  setVisible?(visible: boolean): void;
}
type Api = {
  collectorState(): Promise<unknown>;
  notificationConsent(): Promise<unknown>;
  startBackgroundCapture(port: BackgroundNativePort, authority: {collectorVersion: number; consentVersion: number}, ticket: number, current: () => boolean, pilotSource?: BankPilotSource): Promise<boolean>;
};
/** A missing bridge response is not a successful stop; retain the OS-removal recovery notice. */
function bounded<T>(operation: Promise<T>, milliseconds = 8000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("CAPTURE_TIMEOUT")), milliseconds);
    operation.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
}
/** UI는 상태만 조회한다. 백그라운드 수집/HTTP/토큰 보관은 네이티브 메모리 경계에서 처리한다. */
export class BackgroundRuntime implements CaptureController {
  readonly background = true;
  get syntheticOnly() { return this.native.syntheticCaptureOnly !== false; }
  private state: CaptureUiState = {phase:"stopped", result:null, notice:null};
  private listeners = new Set<() => void>();
  private generation = 0;
  private visible = true;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private readonly getScope: () => AccessScope | null, private readonly api: Api,
    private readonly access: NotificationAccessPort, private readonly native: BackgroundNativePort) {}
  snapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => {this.listeners.delete(listener);}; };
  prepareStart(pilotSource?: BankPilotSource) {
    const scope = this.getScope(), generation = this.generation;
    return async () => {
      if (!scope || generation !== this.generation || !this.sameScope(scope)) return;
      if (["running", "checking", "stopping"].includes(this.state.phase)) return;
      if (this.syntheticOnly === Boolean(pilotSource)) return;
      const run = ++this.generation;
      this.publish({phase:"checking", result:null, notice:null});
      try {
        const ticket = z.number().int().positive().safe().parse(await bounded(this.native.prepareBackgroundCapture()));
        if (run !== this.generation || !this.sameScope(scope)) return;
        const [rawCollector, rawConsent, os] = await bounded(Promise.all([
          this.api.collectorState(), this.api.notificationConsent(), this.access.getStatus(),
        ]));
        const collector = CollectorStateSchema.parse(rawCollector), consent = NotificationConsentStateSchema.parse(rawConsent);
        if (!this.sameScope(scope) || run !== this.generation) return;
        if (collector.state !== "active_here" || consent.state !== "granted" ||
          consent.noticeVersion !== NOTIFICATION_NOTICE_VERSION || !os.accessGranted || !os.listenerConnected)
          throw Error("DENIED");
        const current = () => run === this.generation && this.sameScope(scope);
        const started = await bounded(this.api.startBackgroundCapture(this.native,
          {collectorVersion: collector.version, consentVersion: consent.version}, ticket, current, pilotSource));
        // Explicit stop already invalidated this ticket. Do not stop a newer run.
        if (run !== this.generation) return;
        if (!this.sameScope(scope)) { await this.stop(); return; }
        if (!started) throw Error("DENIED");
        await this.refresh(run);
      } catch { if (run === this.generation) await this.fail("로그인·대표 기기·새 동의·Android 접근과 서버 연결을 확인해 주세요."); }
    };
  }
  async stop() {
    const run = ++this.generation;
    clearTimeout(this.timer);
    this.publish({phase:"stopping", result:null, notice:null});
    try {
      await bounded(this.native.stopBackgroundCapture(), 3000);
      if (run === this.generation) this.publish({phase:"stopped", result:null, notice:null});
    } catch {
      if (run === this.generation) this.publish({phase:"error", result:null,
        notice:this.syntheticOnly ? "중지 확인을 받지 못했어요. Android 설정에서 Account Book의 알림 접근을 꺼 주세요."
          : "서버의 시험 중지 확인을 받지 못했어요. Android 설정에서 알림 접근을 끄고 시험 장부에서 마지막 거래를 확인해 주세요."});
    }
  }
  /** 세션 갱신은 기존 네이티브 자격을 무효화한다. 완료된 중지만 확인한 뒤 갱신을 허용한다. */
  async stopForCredentialRotation() {
    const wasActive = this.state.phase === "running" || this.state.phase === "checking";
    if (!wasActive && this.state.phase === "stopped") return;
    const expected = this.generation + 1;
    await this.stop();
    if (this.generation !== expected || this.state.phase !== "stopped") throw Error("CAPTURE_STOP_UNCONFIRMED");
    this.publish({phase:"stopped",result:null,notice:"로그인 인증을 갱신하면서 판독을 중지했어요. 알림 수집 설정에서 판독 시작을 다시 눌러 주세요. 빠진 내역은 장부 확인 후 수기로 보완해 주세요."});
  }
  /** 화면이 숨겨져도 네이티브 실행은 유지한다. 표시용 polling만 중지하며 복귀 시 자동 시작하지 않는다. */
  setVisible(visible: boolean) {
    this.visible = visible; clearTimeout(this.timer);
    if (visible && (this.state.phase === "running" || (this.state.phase === "stopping" && this.state.notice !== null))) void this.refresh(this.generation);
  }
  private async refresh(run: number) {
    try {
      const value = BackgroundSnapshotSchema.parse(await bounded(this.native.backgroundCaptureSnapshot(), 3000));
      if (run !== this.generation) return;
      const checkpoint = value.stage ? checkpoints[value.stage] : undefined;
      if (!value.running) {
        if (value.reason === "pilot_closing") {
          this.publish({phase:"stopping",result:null,checkpoint,notice:"휴대폰 판독을 중지했어요. 서버의 시험 종료를 확인하고 있어요."});
          if (this.visible) this.timer=setTimeout(()=>{void this.refresh(run);},1500);
          return;
        }
        const expected = !value.reason || value.reason === "pilot_complete" || value.reason === "pilot_expired";
        this.publish({phase:expected ? "stopped" : "error", result:null, checkpoint,
          notice:stoppedNotice(value.reason),
          ...(value.reason === "time_setup_required" ? {recovery:"residence" as const} : {})});
        return;
      }
      this.publish({phase:"running", result:{running:true,parsed:value.parsed,unrecognized:value.unrecognized,last:null}, stored:value.stored, checkpoint,
        notice:value.reason === "review" ? "같은 거래일 수 있는 알림이 있어요. 장부의 중복 확인에서 정리해 주세요." : null});
      if (this.visible) this.timer = setTimeout(() => {void this.refresh(run);}, 1500);
    } catch { if (run === this.generation) await this.fail("수집 상태를 확인하지 못했어요. 권한과 앱 연결을 확인해 주세요."); }
  }
  private async fail(notice: string) {
    const stoppedGeneration = this.generation + 1;
    await this.stop();
    if (this.generation === stoppedGeneration && this.state.phase === "stopped") this.publish({phase:"error",result:null,notice});
  }
  private sameScope(expected: AccessScope) {
    const value = this.getScope();
    return value?.userId === expected.userId && value.deviceId === expected.deviceId &&
      value.origin === expected.origin && value.generation === expected.generation;
  }
  private publish(state: CaptureUiState) { this.state = state; this.listeners.forEach(listener => listener()); }
}
