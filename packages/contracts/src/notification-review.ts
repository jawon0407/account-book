import { z } from "zod";
import {
  LedgerIdSchema,
  VersionSchema,
  PositiveKrwAmountSchema,
} from "./ledger-common.js";
import { TransactionSchema } from "./transactions.js";
import { TransactionTimeSnapshotSchema } from "./transaction-time.js";
import { NotificationReceiptSchema } from "./notification-ingestion.js";
/** 판독 원문이 아니라 사용자가 판별할 최소 거래 제안만 저장한다. */
export const NotificationProposalSchema = z
  .object({
    type: z.enum(["income", "expense"]),
    amountKrw: PositiveKrwAmountSchema,
    counterpartyName: z.string().min(1).max(200).nullable(),
    accountId: LedgerIdSchema.nullable(),
    accountResolution: z.enum(["matched", "no_match", "ambiguous", "archived"]),
    time: TransactionTimeSnapshotSchema,
  })
  .strict();
export type NotificationProposal = z.infer<typeof NotificationProposalSchema>;
export const NotificationReviewSchema = z
  .object({
    id: LedgerIdSchema,
    version: VersionSchema,
    state: z.enum(["pending", "same"]),
    proposed: NotificationProposalSchema,
    possible: z.array(TransactionSchema).max(20),
  })
  .strict();
export type NotificationReview = z.infer<typeof NotificationReviewSchema>;
export const NotificationReviewQuerySchema = z
  .object({
    state: z.enum(["pending", "same"]).optional(),
    cursor: LedgerIdSchema.optional(),
  })
  .strict();
export type NotificationReviewQuery = z.infer<
  typeof NotificationReviewQuerySchema
>;
export const NotificationReviewListSchema = z
  .object({
    items: z.array(NotificationReviewSchema).max(50),
    nextCursor: LedgerIdSchema.nullable(),
  })
  .strict();
export const ResolveNotificationReviewSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("same"),
      expectedVersion: VersionSchema,
      transactionId: LedgerIdSchema,
      transactionVersion: VersionSchema,
    })
    .strict(),
  z
    .object({
      action: z.literal("separate"),
      expectedVersion: VersionSchema,
      transactionVersion: VersionSchema.optional(),
    })
    .strict(),
]);
export type ResolveNotificationReview = z.infer<
  typeof ResolveNotificationReviewSchema
>;
export const NotificationReviewResultSchema = z
  .object({ id: LedgerIdSchema, receipt: NotificationReceiptSchema })
  .strict();
