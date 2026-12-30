import {z} from "zod";
import {LedgerIdSchema,VersionSchema,TimestampSchema} from "./ledger-common.js";
/** 앱 이름 표시와 달리 OS 패키지명은 정확히 일치해야 한다. 임의 URL은 받지 않는다. */
export const NotificationSourceAppSchema=z.string().min(3).max(150).regex(/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/);
export const NotificationParserSchema=z.enum(["kb-v1","kakao-v1","toss-v1","financial-message-v1"]);
export const AccountSuffixSchema=z.string().regex(/^\d{3,4}$/);
const retiredMessageApps = new Set([
  "com.kakao.talk",
  "com.samsung.android.messaging",
  "com.google.android.apps.messaging",
  "com.android.messaging",
  "com.android.mms",
]);

export function notificationMappingRestriction(
  sourceApp: string,
  parserVersion: string,
): "sourceApp" | "parserVersion" | null {
  if (retiredMessageApps.has(sourceApp)) return "sourceApp";
  if (parserVersion === "financial-message-v1" && sourceApp !== "com.android.shell") {
    return "parserVersion";
  }
  return null;
}

const fields={sourceApp:NotificationSourceAppSchema,parserVersion:NotificationParserSchema,
  accountSuffix:AccountSuffixSchema.nullable(),accountId:LedgerIdSchema,enabled:z.boolean()};
export const SourceMappingSaveSchema=z.object({id:LedgerIdSchema,expectedVersion:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),...fields}).strict()
  .superRefine((value, ctx) => {
    const restriction = notificationMappingRestriction(value.sourceApp, value.parserVersion);
    // The repository must verify the identity and version of an existing row.
    if (!restriction || (value.expectedVersion > 0 && !value.enabled)) return;
    ctx.addIssue({ code: "custom", path: [restriction], message: "NOTIFICATION_MAPPING_SOURCE_RETIRED" });
  });
export type SourceMappingSave=z.infer<typeof SourceMappingSaveSchema>;
export const SourceMappingSchema=z.object({id:LedgerIdSchema,version:VersionSchema,...fields,updatedAt:TimestampSchema}).strict();
export type SourceMapping=z.infer<typeof SourceMappingSchema>;
export const SourceMappingListSchema=z.object({items:z.array(SourceMappingSchema).max(1000)}).strict();
