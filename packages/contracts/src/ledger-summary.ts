import { z } from "zod";
import {
  LedgerIdSchema,
  LocalDateSchema,
  SignedKrwBalanceSchema,
} from "./ledger-common.js";
const ids = z
  .array(LedgerIdSchema)
  .min(1)
  .max(30)
  .refine((v) => new Set(v).size === v.length)
  .transform((v) => [...v].sort());
export const LedgerSummaryQuerySchema = z
  .object({
    from: LocalDateSchema.optional(),
    to: LocalDateSchema.optional(),
    accountIds: ids.optional(),
    categoryIds: ids.optional(),
    groupBy: z
      .enum(["none", "day", "week", "month", "year", "account", "category"])
      .default("month"),
  })
  .strict()
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: "SUMMARY_DATE_ORDER",
  });
export type LedgerSummaryQuery = z.input<typeof LedgerSummaryQuerySchema>;
export const LedgerSummaryTotalsSchema = z
  .object({
    count: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    incomeKrw: SignedKrwBalanceSchema,
    expenseKrw: SignedKrwBalanceSchema,
    netChangeKrw: SignedKrwBalanceSchema,
    transferInKrw: SignedKrwBalanceSchema,
    transferOutKrw: SignedKrwBalanceSchema,
    linkedReturnKrw: SignedKrwBalanceSchema,
    compensationKrw: SignedKrwBalanceSchema,
    incomeExcludingTransfersAndReturnsKrw: SignedKrwBalanceSchema,
    expenseExcludingTransfersKrw: SignedKrwBalanceSchema,
    // Expense minus outgoing transfer principal and linked returns; explicit compensation is not a return.
    netConsumptionKrw: SignedKrwBalanceSchema,
    uncertainTimeCount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  })
  .strict();
export const LedgerSummarySchema = z
  .object({
    groupBy: z.enum([
      "none",
      "day",
      "week",
      "month",
      "year",
      "account",
      "category",
    ]),
    totals: LedgerSummaryTotalsSchema,
    buckets: z
      .array(
        z
          .object({
            key: z.string().min(1).max(40),
            totals: LedgerSummaryTotalsSchema,
          })
          .strict(),
      )
      .max(366),
  })
  .strict();
export type LedgerSummary = z.infer<typeof LedgerSummarySchema>;
