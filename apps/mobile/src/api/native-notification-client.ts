import {
  IdempotencyKeySchema,
  SyntheticNotificationIngestionInputSchema,
  NotificationReceiptSchema,
  type NotificationIngestionInput,
  type NotificationReceipt,
} from "@account-book/contracts";
import type { z } from "zod";
import { ClientError } from "./client-error";

type Request = <T>(
  path: string,
  method: "GET" | "POST",
  schema: z.ZodType<T>,
  token: string,
  body?: unknown,
) => Promise<T>;
/** 토큰은 기존 HTTPS 경계에만 전달한다. 쓰기 재전송과 사용자/기기 식별자 주입은 하지 않는다. */
export class NativeNotificationClient {
  constructor(private readonly request: Request) {}
  /** @param token 현재 인증 토큰. @param input 합성 알림의 최소 정규화 자료와 검증된 권한 세대. */
  async create(
    token: string,
    input: NotificationIngestionInput,
  ): Promise<NotificationReceipt> {
    const parsed = SyntheticNotificationIngestionInputSchema.safeParse(input);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.match(
      await this.request(
        "notification-transactions",
        "POST",
        NotificationReceiptSchema,
        token,
        parsed.data,
      ),
      parsed.data.eventId,
    );
  }
  /** @param eventId 같은 접수 UUID. 새 POST 없이 저장 결과만 한 번 조회한다. */
  async get(token: string, eventId: string): Promise<NotificationReceipt> {
    const parsed = IdempotencyKeySchema.safeParse(eventId);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.match(
      await this.request(
        `notification-transactions/${parsed.data}`,
        "GET",
        NotificationReceiptSchema,
        token,
      ),
      parsed.data,
    );
  }
  private match(
    value: NotificationReceipt,
    eventId: string,
  ): NotificationReceipt {
    if (value.eventId !== eventId.toLowerCase())
      throw new ClientError("INVALID_RESPONSE");
    return value;
  }
}
