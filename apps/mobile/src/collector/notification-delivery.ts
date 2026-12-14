import { z } from "zod";
import {
  AccountSuffixSchema,
  NotificationParserSchema,
} from "@account-book/contracts";

const EventId = z.uuid({ version: "v4" });
/** 합성 시험 전용 전달 자료. 전체 계좌번호/원문 대신 끝 3~4자리만 새 동의 후 전달한다. */
const NotificationEventSchema = z
  .object({
    eventId: EventId,
    sourceApp: z.literal("com.android.shell"),
    parserVersion: NotificationParserSchema,
    direction: z.enum(["income", "expense"]),
    amount: z.number().int().min(1).max(999999999999),
    counterpartyName: z.string().trim().min(1).max(80).nullable(),
    localTime: z.string().regex(/^(?:(?:\d{4}\/)?\d{2}\/\d{2} \d{2}:\d{2})?$/),
    receivedAt: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    timeNeedsReview: z.literal(true),
    accountSuffix: AccountSuffixSchema.nullable().optional(),
    arrival: z
      .object({
        runId: EventId,
        elapsedMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
      })
      .strict()
      .optional(),
  })
  .strict();
const Batch = z
  .array(NotificationEventSchema)
  .max(32)
  .refine(
    (events) =>
      new Set(events.map((event) => event.eventId)).size === events.length,
  );
export type NotificationEvent = z.infer<typeof NotificationEventSchema>;
export interface DeliveryPort {
  pending(epoch: number): Promise<unknown>;
  acknowledge(epoch: number, eventId: string): Promise<boolean>;
}

/** 한 로그인·판독 실행에만 유효한 전달 창구. 네트워크 전송·자동 재시도·디스크 저장은 하지 않는다. */
export class NotificationDelivery {
  private observed = new Set<string>();
  /** @param port Android 메모리 보관소 @param epoch 네이티브 실행 번호 @param current 현재 계정/실행 여부 */
  constructor(
    private readonly port: DeliveryPort,
    private readonly epoch: number,
    private readonly current: () => boolean,
  ) {}
  /** 확인만으로 삭제하지 않는다. 다시 읽더라도 Android가 생성한 동일 ID를 유지한다. */
  async read(): Promise<NotificationEvent[]> {
    try {
      this.check();
      const events = Batch.parse(
        await this.bounded(this.port.pending(this.epoch)),
      );
      this.check();
      this.observed = new Set(events.map((event) => event.eventId));
      return events;
    } catch {
      this.observed.clear();
      throw new Error("DELIVERY_UNAVAILABLE");
    }
  }
  /** 향후 서버의 저장 완료가 확인된 ID만 전달할 것. 호출 자체로 서버 저장을 보장하지 않는다. */
  async acknowledge(eventId: string): Promise<boolean> {
    try {
      this.check();
      if (!EventId.safeParse(eventId).success || !this.observed.has(eventId))
        return false;
      const accepted = await this.bounded(
        this.port.acknowledge(this.epoch, eventId),
      );
      this.check();
      if (accepted) this.observed.delete(eventId);
      return accepted;
    } catch {
      this.observed.clear();
      throw new Error("DELIVERY_UNAVAILABLE");
    }
  }
  private check(): void {
    if (!this.current()) throw new Error("DELIVERY_UNAVAILABLE");
  }
  private async bounded<T>(operation: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("DELIVERY_UNAVAILABLE")),
            2500,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}
