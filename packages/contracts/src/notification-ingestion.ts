import { z } from "zod";
import { IdempotencyKeySchema, LedgerIdSchema } from "./ledger-common.js";
import { UtcInstantSchema } from "./ledger-time.js";
import { ManualLedgerTimeInputSchema } from "./transaction-time.js";
import {
  AccountSuffixSchema,
  NotificationParserSchema,
  notificationMappingRestriction,
} from "./source-mappings.js";

const Generation = z.number().int().min(1).max(2_147_483_647);
const PositiveKrw = z.number().int().min(1).max(999_999_999_999);

/** Only direct bank packages can be armed in the isolated Android pilot. */
export const BankPilotSourceSchema = z.enum([
  "com.kbstar.kbbank",
  "com.kakaobank.channel",
  "viva.republica.toss",
]);
export type BankPilotSource = z.infer<typeof BankPilotSourceSchema>;
export const BankPilotStartInputSchema = z
  .object({ sourceApp: BankPilotSourceSchema })
  .strict();
export const BankPilotEligibilitySchema = z
  .object({ eligible: z.literal(true), sourceApp: BankPilotSourceSchema })
  .strict();
export const BankPilotStartResultSchema = BankPilotEligibilitySchema.extend({
  remainingMs: z.number().int().min(1).max(600_000),
});

/** 원문 대신 판독된 최소 값만 받는다. 기기/사용자 신원은 서명된 세션에서 결정한다. */
export const NotificationPaymentInstrumentSchema = z.enum([
  "kb-check-card",
  "toss-bank",
  "unknown",
]);

export const NotificationIngestionInputSchema = z
  .object({
    eventId: IdempotencyKeySchema,
    collectorVersion: Generation,
    consentVersion: Generation,
    sourceApp: z.enum([
      ...BankPilotSourceSchema.options,
      "com.android.shell",
    ]),
    parserVersion: NotificationParserSchema,
    type: z.enum(["income", "expense"]),
    amountKrw: PositiveKrw,
    feeKrw: PositiveKrw.optional(),
    counterpartyName: z
      .string()
      .min(1)
      .max(80)
      .refine(
        (value) => value === value.trim() && !/[\p{Cc}\p{Cf}]/u.test(value),
      )
      .nullable(),
    receivedAt: UtcInstantSchema,
    // 구조는 수기 시각과 같지만 출처는 서버에서 notification으로 고정한다.
    transactionTime: ManualLedgerTimeInputSchema.optional(),
    accountSuffix: AccountSuffixSchema.nullable().optional(),
    paymentInstrument: NotificationPaymentInstrumentSchema.optional(),
    arrival: z
      .object({
        runId: IdempotencyKeySchema,
        elapsedMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    ({ sourceApp, parserVersion }) => !notificationMappingRestriction(sourceApp, parserVersion),
    { path: ["parserVersion"], message: "NOTIFICATION_SOURCE_FORMAT_MISMATCH" },
  )
  .refine(
    ({ paymentInstrument, sourceApp, parserVersion, type }) => {
      if (paymentInstrument === undefined) return true;
      const toss =
        sourceApp === "viva.republica.toss" && parserVersion === "toss-v1";
      const kb = sourceApp === "com.kbstar.kbbank" && parserVersion === "kb-v1";
      if (paymentInstrument === "toss-bank") return toss;
      if (paymentInstrument === "unknown") return toss && type === "expense";
      return type === "expense" && (kb || toss);
    },
    {
      path: ["paymentInstrument"],
      message: "NOTIFICATION_PAYMENT_INSTRUMENT_SOURCE_MISMATCH",
    },
  )
  .refine(
    ({ feeKrw, sourceApp, parserVersion }) =>
      feeKrw === undefined ||
      (sourceApp === "com.android.shell" && parserVersion === "financial-message-v1"),
    { path: ["feeKrw"], message: "NOTIFICATION_FEE_SYNTHETIC_ONLY" },
  );
export type NotificationIngestionInput = z.infer<
  typeof NotificationIngestionInputSchema
>;

/** 개발 연결은 합성 자료만 허용한다. 실제 금융 출처는 후속 출시 승인 전 이 경로를 통과하지 못한다. */
export const SyntheticNotificationIngestionInputSchema =
  NotificationIngestionInputSchema.safeExtend({
    sourceApp: z.literal("com.android.shell"),
  });

/** 같은 접수 결과를 찾기 위한 최소 응답. 금융 값은 기존 거래 조회 경로로만 읽는다. */
export const NotificationReceiptSchema = z
  .object({
    eventId: IdempotencyKeySchema,
    transactionId: LedgerIdSchema.nullable(),
    status: z.enum(["stored", "linked", "review", "discarded"]).optional(),
    timeNeedsReview: z.boolean(),
  })
  .strict()
  .refine(
    (value) =>
      value.status === "review" || value.status === "discarded"
        ? value.transactionId === null
        : value.transactionId !== null,
    { message: "RECEIPT_STATE_INVALID" },
  );
export type NotificationReceipt = z.infer<typeof NotificationReceiptSchema>;
