import { z } from "zod";
import {
  LedgerIdSchema,
  PositiveKrwAmountSchema,
  TimestampSchema,
  VersionSchema,
} from "./ledger-common.js";
import { TransactionSchema } from "./transactions.js";

// UUID keysets remain valid if the last row was concurrently unlinked/restored.
const RelationPageSizeSchema = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^[1-9][0-9]?$/)
      .transform(Number),
  ])
  .pipe(z.number().int().min(1).max(50));
export const TrashListQuerySchema = z
  .object({
    cursor: LedgerIdSchema.optional(),
    limit: RelationPageSizeSchema.optional(),
  })
  .strict();
export type TrashListQuery = z.input<typeof TrashListQuerySchema>;
export const RelationListQuerySchema = TrashListQuerySchema.extend({
  transactionId: LedgerIdSchema.optional(),
});
export type RelationListQuery = z.input<typeof RelationListQuerySchema>;

/** Versions bind relationship changes and deletion previews to the transactions the user actually saw. */
export const RelationTransactionVersionSchema = z
  .object({ id: LedgerIdSchema, expectedVersion: VersionSchema })
  .strict();
export type RelationTransactionVersion = z.infer<
  typeof RelationTransactionVersionSchema
>;
const VersionsSchema = z
  .array(RelationTransactionVersionSchema)
  .min(1)
  .max(100)
  .refine(
    (items) => new Set(items.map((item) => item.id)).size === items.length,
    { message: "RELATION_DUPLICATE_TRANSACTION" },
  );
export const RefundAllocationSchema = z
  .object({
    expenseTransactionId: LedgerIdSchema,
    incomeTransactionId: LedgerIdSchema,
    amountKrw: PositiveKrwAmountSchema,
    component: z.enum(["refund", "compensation"]).nullable().optional(),
  })
  .strict();
export type RefundAllocation = z.infer<typeof RefundAllocationSchema>;
export const CreateTransferLinkInputSchema = z
  .object({
    expense: RelationTransactionVersionSchema,
    income: RelationTransactionVersionSchema,
    principalKrw: PositiveKrwAmountSchema,
  })
  .strict()
  .refine((value) => value.expense.id !== value.income.id, {
    message: "RELATION_DISTINCT_TRANSACTIONS_REQUIRED",
  });
export type CreateTransferLinkInput = z.infer<
  typeof CreateTransferLinkInputSchema
>;
export const UnlinkRelationInputSchema = z
  .object({ expectedVersion: VersionSchema, transactions: VersionsSchema })
  .strict();
export type UnlinkRelationInput = z.infer<typeof UnlinkRelationInputSchema>;
const PurchaseFields = {
  title: z.string().trim().min(1).max(100),
  transactions: VersionsSchema,
  allocations: z.array(RefundAllocationSchema).max(500),
  excessCompensationConfirmed: z.boolean(),
};
/** @param value Purchase input. @returns Whether every allocation uses unique, declared endpoints. */
function validAllocations(value: {
  transactions: RelationTransactionVersion[];
  allocations: RefundAllocation[];
}) {
  const ids = new Set(value.transactions.map((item) => item.id));
  return (
    new Set(
      value.allocations.map(
        (item) =>
          `${item.expenseTransactionId}:${item.incomeTransactionId}:${item.component ?? "unspecified"}`,
      ),
    ).size === value.allocations.length &&
    value.allocations.every(
      (item) =>
        item.expenseTransactionId !== item.incomeTransactionId &&
        ids.has(item.expenseTransactionId) &&
        ids.has(item.incomeTransactionId),
    )
  );
}
export const CreatePurchaseGroupInputSchema = z
  .object(PurchaseFields)
  .strict()
  .refine(validAllocations, { message: "REFUND_ALLOCATION_ENDPOINTS_INVALID" });
export type CreatePurchaseGroupInput = z.infer<
  typeof CreatePurchaseGroupInputSchema
>;
// Replacement includes versions for old members too, including members removed by this request.
export const UpdatePurchaseGroupInputSchema = z
  .object({
    ...PurchaseFields,
    expectedVersion: VersionSchema,
    previousTransactions: VersionsSchema,
  })
  .strict()
  .refine(validAllocations, { message: "REFUND_ALLOCATION_ENDPOINTS_INVALID" });
export type UpdatePurchaseGroupInput = z.infer<
  typeof UpdatePurchaseGroupInputSchema
>;
export const TransferLinkSchema = z
  .object({
    id: LedgerIdSchema,
    version: VersionSchema,
    expenseTransactionId: LedgerIdSchema,
    incomeTransactionId: LedgerIdSchema,
    principalKrw: PositiveKrwAmountSchema,
    feeKrw: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    transactions: z.array(TransactionSchema).length(2),
  })
  .strict();
export type TransferLink = z.infer<typeof TransferLinkSchema>;
export const TransferLinkSummarySchema = TransferLinkSchema.omit({
  transactions: true,
});
export type TransferLinkSummary = z.infer<typeof TransferLinkSummarySchema>;
export const TransferLinkListSchema = z
  .object({
    items: z.array(TransferLinkSummarySchema).max(50),
    nextCursor: LedgerIdSchema.nullable(),
  })
  .strict();
export type TransferLinkList = z.infer<typeof TransferLinkListSchema>;
export const PurchaseGroupSchema = z
  .object({
    id: LedgerIdSchema,
    version: VersionSchema,
    title: z.string().min(1).max(100),
    excessCompensationConfirmed: z.boolean(),
    transactions: z.array(TransactionSchema).min(1).max(100),
    allocations: z.array(RefundAllocationSchema).max(500),
  })
  .strict();
export type PurchaseGroup = z.infer<typeof PurchaseGroupSchema>;
export const PurchaseGroupSummarySchema = PurchaseGroupSchema.omit({
  transactions: true,
  allocations: true,
}).extend({
  transactionCount: z.number().int().min(1).max(100),
  allocationCount: z.number().int().min(0).max(500),
});
export type PurchaseGroupSummary = z.infer<typeof PurchaseGroupSummarySchema>;
export const PurchaseGroupListSchema = z
  .object({
    items: z.array(PurchaseGroupSummarySchema).max(50),
    nextCursor: LedgerIdSchema.nullable(),
  })
  .strict();
export type PurchaseGroupList = z.infer<typeof PurchaseGroupListSchema>;
export const TrashRelationSchema = z
  .object({
    kind: z.enum(["transfer", "purchase"]),
    id: LedgerIdSchema,
    expectedVersion: VersionSchema,
  })
  .strict();
export const PreviewTransactionTrashInputSchema = z
  .object({ transactionId: LedgerIdSchema })
  .strict();
export const TransactionTrashPreviewSchema = z
  .object({
    transactionId: LedgerIdSchema,
    transactions: VersionsSchema,
    relation: TrashRelationSchema.nullable(),
  })
  .strict()
  .refine(
    (value) =>
      value.transactions.some((item) => item.id === value.transactionId),
    { message: "TRASH_ROOT_REQUIRED" },
  );
export type TransactionTrashPreview = z.infer<
  typeof TransactionTrashPreviewSchema
>;
export const DeleteTransactionBundleInputSchema = TransactionTrashPreviewSchema;
export type DeleteTransactionBundleInput = TransactionTrashPreview;
export const RestoreTransactionBundleInputSchema = z
  .object({ expectedVersion: VersionSchema })
  .strict();
export type RestoreTransactionBundleInput = z.infer<
  typeof RestoreTransactionBundleInputSchema
>;
export const TransactionTrashBatchSchema = z
  .object({
    id: LedgerIdSchema,
    version: VersionSchema,
    deletedAt: TimestampSchema,
    restoreUntil: TimestampSchema,
    restoredAt: TimestampSchema.nullable(),
    transactions: z.array(TransactionSchema).min(1).max(100),
    relation: TrashRelationSchema.nullable(),
  })
  .strict();
export type TransactionTrashBatch = z.infer<typeof TransactionTrashBatchSchema>;
export const TransactionTrashSummarySchema = TransactionTrashBatchSchema.omit({
  transactions: true,
}).extend({ transactionCount: z.number().int().min(1).max(100) });
export type TransactionTrashSummary = z.infer<
  typeof TransactionTrashSummarySchema
>;
export const TransactionTrashListSchema = z
  .object({
    items: z.array(TransactionTrashSummarySchema).max(50),
    nextCursor: LedgerIdSchema.nullable(),
  })
  .strict();
export type TransactionTrashList = z.infer<typeof TransactionTrashListSchema>;
export const RelationUnlinkedSchema = z.object({ id: LedgerIdSchema }).strict();
