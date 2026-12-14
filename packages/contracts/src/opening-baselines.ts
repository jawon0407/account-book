import { z } from "zod";
import {
  LedgerIdSchema,
  LocalDateSchema,
  SignedKrwBalanceSchema,
} from "./ledger-common.js";
import { LedgerTimeZoneSchema, UtcInstantSchema } from "./ledger-time.js";

/** 시작 잔액은 거래가 아니다. null은 미설정, 0은 사용자가 확인한 0원이다. */
export const OpeningBaselineSaveSchema = z
  .object({
    expectedVersion: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    amountKrw: SignedKrwBalanceSchema.nullable(),
    referenceAt: UtcInstantSchema.nullable(),
    timeZone: LedgerTimeZoneSchema.nullable(),
  })
  .strict()
  .refine(
    (v) =>
      v.amountKrw === null
        ? v.referenceAt === null && v.timeZone === null
        : v.referenceAt !== null && v.timeZone !== null,
    { message: "BASELINE_REFERENCE_REQUIRED" },
  );
export type OpeningBaselineSave = z.infer<typeof OpeningBaselineSaveSchema>;

export const OpeningBaselineSchema = z
  .object({
    accountId: LedgerIdSchema,
    version: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    amountKrw: SignedKrwBalanceSchema.nullable(),
    referenceAt: UtcInstantSchema.nullable(),
    referenceOn: LocalDateSchema.nullable(),
    timeZone: LedgerTimeZoneSchema.nullable(),
    calculatedAt: UtcInstantSchema,
    recordedNetChangeKrw: SignedKrwBalanceSchema,
    recordedBalanceKrw: SignedKrwBalanceSchema.nullable(),
    uncertainTransactionCount: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    estimatedTransactionCount: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    legacyOpeningBalance: z.boolean(),
  })
  .strict();
export type OpeningBaseline = z.infer<typeof OpeningBaselineSchema>;
