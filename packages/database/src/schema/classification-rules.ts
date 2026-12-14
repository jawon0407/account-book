import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm/sql";
import { appLedger } from "./ledger-shared.js";
import { profiles } from "./identity.js";
import { ledgerAccounts } from "./ledger-accounts.js";
import { ledgerCategories } from "./ledger-categories.js";
export const classificationRules = appLedger
  .table(
    "classification_rules",
    {
      userId: uuid("user_id").notNull(),
      id: uuid("id").notNull(),
      name: text("name").notNull(),
      enabled: boolean("enabled").notNull().default(false),
      kind: text("kind").notNull(),
      categoryId: uuid("category_id").notNull(),
      accountId: uuid("account_id"),
      sourceApp: text("source_app"),
      counterparties: text("counterparties").array().notNull(),
      minAmount: bigint("min_amount", { mode: "bigint" }),
      maxAmount: bigint("max_amount", { mode: "bigint" }),
      weekdays: integer("weekdays")
        .array()
        .notNull()
        .default(sql`'{}'::integer[]`),
      startTime: text("start_time"),
      endTime: text("end_time"),
      version: bigint("version", { mode: "bigint" }).notNull().default(1n),
      updatedAt: timestamp("updated_at", { withTimezone: true })
        .notNull()
        .default(sql`clock_timestamp()`),
    },
    (t) => [
      primaryKey({ columns: [t.userId, t.id] }),
      foreignKey({
        name: "classification_rules_user_id_fkey",
        columns: [t.userId],
        foreignColumns: [profiles.userId],
      }).onDelete("cascade"),
      foreignKey({
        name: "classification_rules_category_id_user_id_kind_fkey",
        columns: [t.categoryId, t.userId, t.kind],
        foreignColumns: [
          ledgerCategories.id,
          ledgerCategories.userId,
          ledgerCategories.kind,
        ],
      }),
      foreignKey({
        name: "classification_rules_account_id_user_id_fkey",
        columns: [t.accountId, t.userId],
        foreignColumns: [ledgerAccounts.id, ledgerAccounts.userId],
      }),
      check(
        "classification_rules_name_check",
        sql`char_length(${t.name}) between 1 and 50 and ${t.name}=btrim(${t.name})`,
      ),
      check(
        "classification_rules_kind_check",
        sql`${t.kind} in ('income','expense')`,
      ),
      check(
        "classification_rules_counterparties_check",
        sql`cardinality(${t.counterparties}) between 1 and 10`,
      ),
      check(
        "classification_rules_min_amount_check",
        sql`${t.minAmount} between 1 and 9007199254740991`,
      ),
      check(
        "classification_rules_max_amount_check",
        sql`${t.maxAmount} between 1 and 9007199254740991`,
      ),
      check(
        "classification_rules_weekdays_check",
        sql`cardinality(${t.weekdays})<=7 and ${t.weekdays} <@ array[0,1,2,3,4,5,6]`,
      ),
      check(
        "classification_rules_version_check",
        sql`${t.version} between 1 and 9007199254740991`,
      ),
      check(
        "classification_rules_check",
        sql`${t.minAmount} is null or ${t.maxAmount} is null or ${t.minAmount}<=${t.maxAmount}`,
      ),
      check(
        "classification_rules_source_app_check",
        sql`${t.sourceApp} is null or (char_length(${t.sourceApp})<=150 and ${t.sourceApp} ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$')`,
      ),
      check(
        "classification_rules_check1",
        sql`(${t.startTime} is null and ${t.endTime} is null) or (${t.startTime} is not null and ${t.endTime} is not null and ${t.startTime}<>${t.endTime} and ${t.startTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and ${t.endTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')`,
      ),
      index("classification_rules_owner_active")
        .on(t.userId, t.kind)
        .where(sql`${t.enabled}`),
    ],
  )
  .enableRLS();
