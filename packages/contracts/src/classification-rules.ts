import { z } from "zod";
import {
  LedgerIdSchema,
  PositiveKrwAmountSchema,
  TimestampSchema,
  VersionSchema,
} from "./ledger-common.js";
import { NotificationSourceAppSchema } from "./source-mappings.js";
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
// 별칭·이름의 최대 UTF-8 길이와 JSON 메타데이터를 포함해 1 MiB 이내로 제한한다.
export const MAX_CLASSIFICATION_RULES = 100;
const readable = /^[^\p{Cc}\p{Cs}]+$/u;
const fields = {
  name: z.string().trim().min(1).max(50).regex(readable),
  enabled: z.boolean(),
  kind: z.enum(["income", "expense"]),
  categoryId: LedgerIdSchema,
  counterparties: z
    .array(z.string().trim().min(1).max(200).regex(readable))
    .min(1)
    .max(10)
    .refine((v) => new Set(v).size === v.length),
  accountId: LedgerIdSchema.nullable(),
  sourceApp: NotificationSourceAppSchema.nullable(),
  minAmount: PositiveKrwAmountSchema.nullable(),
  maxAmount: PositiveKrwAmountSchema.nullable(),
  weekdays: z
    .array(z.number().int().min(0).max(6))
    .max(7)
    .refine((v) => new Set(v).size === v.length),
  startTime: clock.nullable(),
  endTime: clock.nullable(),
};
function boundaries(v: {
  minAmount: number | null;
  maxAmount: number | null;
  startTime: string | null;
  endTime: string | null;
}) {
  return (
    (v.minAmount === null ||
      v.maxAmount === null ||
      v.minAmount <= v.maxAmount) &&
    ((v.startTime === null && v.endTime === null) ||
      (v.startTime !== null && v.endTime !== null && v.startTime !== v.endTime))
  );
}
export const ClassificationRuleSaveSchema = z
  .object({
    id: LedgerIdSchema,
    expectedVersion: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    ...fields,
  })
  .strict()
  .refine(boundaries, "RULE_BOUNDARY_INVALID");
export type ClassificationRuleSave = z.infer<
  typeof ClassificationRuleSaveSchema
>;
export const ClassificationRuleSchema = z
  .object({
    id: LedgerIdSchema,
    version: VersionSchema,
    updatedAt: TimestampSchema,
    ...fields,
  })
  .strict()
  .refine(boundaries);
export type ClassificationRule = z.infer<typeof ClassificationRuleSchema>;
export const ClassificationRuleListSchema = z
  .object({
    items: z.array(ClassificationRuleSchema).max(MAX_CLASSIFICATION_RULES),
  })
  .strict();
export const ClassificationPreviewInputSchema = z
  .object({ rule: ClassificationRuleSaveSchema, transactionId: LedgerIdSchema })
  .strict();
export const ClassificationPreviewSchema = z
  .object({
    categoryId: LedgerIdSchema.nullable(),
    matchedRuleIds: z.array(LedgerIdSchema).max(1000),
    outcome: z.enum(["matched", "no_match", "conflict", "inactive_category"]),
  })
  .strict();
export type ClassificationPreview = z.infer<typeof ClassificationPreviewSchema>;
