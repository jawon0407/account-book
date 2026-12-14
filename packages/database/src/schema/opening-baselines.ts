import { sql } from "drizzle-orm/sql";
import {
  bigint,
  check,
  date,
  foreignKey,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { appLedger, ownerForeignKey } from "./ledger-shared.js";
import { ledgerAccounts } from "./ledger-accounts.js";

/** 계좌 잔액의 기준점. 거래 합계와 독립적이며 미설정 상태도 버전 충돌을 검사한다. */
export const accountOpeningBaselines = appLedger
  .table(
    "account_opening_baselines",
    {
      userId: uuid("user_id").notNull(),
      accountId: uuid("account_id").notNull(),
      amountKrw: bigint("amount_krw", { mode: "bigint" }),
      referenceAt: timestamp("reference_at", { withTimezone: true }),
      referenceOn: date("reference_on"),
      timeZone: text("time_zone"),
      version: bigint("version", { mode: "bigint" }).notNull().default(1n),
      updatedAt: timestamp("updated_at", { withTimezone: true })
        .notNull()
        .defaultNow(),
    },
    (t) => [
      primaryKey({ columns: [t.userId, t.accountId] }),
      ownerForeignKey("account_opening_baselines", t.userId),
      foreignKey({
        columns: [t.accountId, t.userId],
        foreignColumns: [ledgerAccounts.id, ledgerAccounts.userId],
      }),
      check(
        "baseline_amount",
        sql`${t.amountKrw} between -9007199254740991 and 9007199254740991`,
      ),
      check(
        "baseline_version",
        sql`${t.version} between 1 and 9007199254740991`,
      ),
      check(
        "baseline_shape",
        sql`(${t.amountKrw} is null and ${t.referenceAt} is null and ${t.referenceOn} is null and ${t.timeZone} is null) or (${t.amountKrw} is not null and ${t.referenceAt} is not null and ${t.referenceOn} is not null and ${t.timeZone} is not null)`,
      ),
    ],
  )
  .enableRLS();
