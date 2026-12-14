import type {
  NotificationIngestionInput,
  NotificationReceipt,
} from "@account-book/contracts";
import type { NotificationDelivery } from "./notification-delivery";
import {
  NotificationReceiptSchema,
  SyntheticNotificationIngestionInputSchema,
} from "@account-book/contracts";
import { ClientError } from "../api/client-error";
import { notificationClock } from "./notification-clock";
export type UploadApi = {
  createNotification(
    input: NotificationIngestionInput,
    current: () => boolean,
  ): Promise<NotificationReceipt>;
  notificationReceipt(
    eventId: string,
    current: () => boolean,
  ): Promise<NotificationReceipt>;
};
export class NotificationUploader {
  private busy = false;
  /** @param api 기존 인증 세션 경계. 원문/토큰을 이 모델이 저장하지 않는다. */
  constructor(private readonly api: UploadApi) {}
  /** 한 검증 주기당 한 건만 전송한다. POST 재시도 없이 불확실한 응답만 동일 ID로 한 번 조회한다. */
  async sendOne(
    delivery: NotificationDelivery,
    authority: { collectorVersion: number; consentVersion: number },
    current: () => boolean,
  ): Promise<
    | "idle"
    | "saved"
    | "linked"
    | "review-required"
    | "unconfirmed"
    | "stale"
    | "time-setup-required"
    | "time-review-required"
  > {
    if (!current()) return "stale";
    if (this.busy) return "idle";
    this.busy = true;
    try {
      const [event] = await delivery.read();
      if (!current()) return "stale";
      if (!event) return "idle";
      const transactionTime = notificationClock(
        event.localTime,
        event.receivedAt,
      );
      const input = SyntheticNotificationIngestionInputSchema.parse({
        eventId: event.eventId,
        sourceApp: event.sourceApp,
        parserVersion: event.parserVersion,
        type: event.direction,
        amountKrw: event.amount,
        counterpartyName: event.counterpartyName,
        receivedAt: new Date(event.receivedAt).toISOString(),
        ...(transactionTime ? { transactionTime } : {}),
        ...(event.accountSuffix !== undefined
          ? { accountSuffix: event.accountSuffix }
          : {}),
        ...(event.arrival ? { arrival: event.arrival } : {}),
        ...authority,
      });
      if (!current()) return "stale";
      let result: unknown;
      try {
        result = await this.api.createNotification(input, current);
      } catch (error) {
        if (!current()) return "stale";
        // POST의 확정 거절만 설정 안내로 구분한다. 응답 유실 뒤 조회 실패는 여전히 불확정이다.
        if (error instanceof ClientError && error.status === 409) {
          if (error.code === "LEDGER_TIME_SETUP_REQUIRED")
            return "time-setup-required";
          if (error.code === "LEDGER_TIME_REVIEW_REQUIRED")
            return "time-review-required";
        }
        const uncertain =
          error instanceof ClientError &&
          (error.code === "NETWORK" ||
            error.code === "INVALID_RESPONSE" ||
            (error.status !== undefined && error.status >= 500));
        if (!uncertain) return "unconfirmed";
        result = await this.api.notificationReceipt(event.eventId, current);
      }
      if (!current()) return "stale";
      const saved = NotificationReceiptSchema.parse(result);
      if (
        saved.eventId !== event.eventId.toLowerCase() ||
        saved.timeNeedsReview !== (transactionTime === undefined)
      )
        return "unconfirmed";
      return (await delivery.acknowledge(event.eventId))
        ? saved.status === "review"
          ? "review-required"
          : saved.status === "linked"
            ? "linked"
            : saved.status === "discarded"
              ? "idle"
              : "saved"
        : "unconfirmed";
    } catch {
      return current() ? "unconfirmed" : "stale";
    } finally {
      this.busy = false;
    }
  }
}
