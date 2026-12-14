import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm/sql";
import { appLedger } from "./ledger-shared.js";
import { profiles } from "./identity.js";
import { ledgerAccounts } from "./ledger-accounts.js";
/** 사용자가 명시적으로 저장한 출처 연결. 원문/전체 계좌번호는 저장하지 않는다. */
export const notificationSourceMappings = appLedger
  .table(
    "notification_source_mappings",
    {
      userId: uuid("user_id").notNull(),
      id: uuid("id").notNull(),
      sourceApp: text("source_app").notNull(),
      parserVersion: text("parser_version").notNull(),
      accountSuffix: text("account_suffix"),
      accountId: uuid("account_id").notNull(),
      enabled: boolean("enabled").notNull().default(false),
      version: bigint("version", { mode: "bigint" }).notNull().default(1n),
      updatedAt: timestamp("updated_at", { withTimezone: true })
        .notNull()
        .default(sql`clock_timestamp()`),
    },
    (t) => [
      primaryKey({ columns: [t.userId, t.id] }),
      foreignKey({
        name: "notification_source_mappings_user_id_fkey",
        columns: [t.userId],
        foreignColumns: [profiles.userId],
      }).onDelete("cascade"),
      foreignKey({
        name: "notification_source_mappings_account_id_user_id_fkey",
        columns: [t.accountId, t.userId],
        foreignColumns: [ledgerAccounts.id, ledgerAccounts.userId],
      }),
      check(
        "notification_source_mappings_version_check",
        sql`${t.version} between 1 and 9007199254740991`,
      ),
      check(
        "notification_source_mappings_source_app_check",
        sql`${t.sourceApp} ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$' and char_length(${t.sourceApp})<=150`,
      ),
      check(
        "notification_source_mappings_parser_version_check",
        sql`${t.parserVersion} in ('kb-v1','kakao-v1','toss-v1','financial-message-v1')`,
      ),
      check(
        "notification_source_mappings_account_suffix_check",
        sql`${t.accountSuffix} is null or ${t.accountSuffix} ~ '^[0-9]{3,4}$'`,
      ),
      index("source_mappings_match")
        .on(t.userId, t.sourceApp, t.parserVersion, t.accountSuffix)
        .where(sql`${t.enabled}`),
    ],
  )
  .enableRLS();
