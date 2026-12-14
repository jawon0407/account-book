import { sql } from "drizzle-orm/sql";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  appLedger,
  ownerForeignKey,
  versionTimeChecks,
} from "./ledger-shared.js";
import { ledgerTransactions } from "./ledger-transactions.js";

/** @returns Independent columns for versioned relationship headers. SQL triggers protect transitions. */
function headerColumns() {
  return {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    version: bigint("version", { mode: "bigint" }).notNull().default(1n),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    unlinkedAt: timestamp("unlinked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  };
}
/** Link existing expense and income without changing their real amounts, dates, or kinds. */
export const ledgerTransferLinks = appLedger
  .table(
    "transfer_links",
    {
      ...headerColumns(),
      expenseTransactionId: uuid("expense_transaction_id").notNull(),
      incomeTransactionId: uuid("income_transaction_id").notNull(),
      principalKrw: bigint("principal_krw", { mode: "bigint" }).notNull(),
    },
    /** @param t Link columns. @returns Owner-bound endpoints, uniqueness, and scalar constraints. */
    (t) => [
      ownerForeignKey("transfer_links", t.userId),
      unique("transfer_links_id_user_id_key").on(t.id, t.userId),
      foreignKey({
        columns: [t.expenseTransactionId, t.userId],
        foreignColumns: [ledgerTransactions.id, ledgerTransactions.userId],
      }),
      foreignKey({
        columns: [t.incomeTransactionId, t.userId],
        foreignColumns: [ledgerTransactions.id, ledgerTransactions.userId],
      }),
      check(
        "transfer_links_principal",
        sql`${t.principalKrw} between 1 and 9007199254740991`,
      ),
      check(
        "transfer_links_distinct",
        sql`${t.expenseTransactionId}<>${t.incomeTransactionId}`,
      ),
      check(
        "transfer_links_state",
        sql`${t.deletedAt} is null or ${t.unlinkedAt} is null`,
      ),
      ...versionTimeChecks("transfer_links", t, t.deletedAt),
      uniqueIndex("transfer_links_expense")
        .on(t.userId, t.expenseTransactionId)
        .where(sql`${t.unlinkedAt} is null`),
      uniqueIndex("transfer_links_income")
        .on(t.userId, t.incomeTransactionId)
        .where(sql`${t.unlinkedAt} is null`),
    ],
  )
  .enableRLS();
/** A purchase owns all member transactions, even while in the recoverable trash. */
export const ledgerPurchaseGroups = appLedger
  .table(
    "purchase_groups",
    {
      ...headerColumns(),
      title: text("title").notNull(),
      excessCompensationConfirmed: boolean("excess_compensation_confirmed")
        .notNull()
        .default(false),
    },
    /** @param t Group columns. @returns Owner binding and title/version checks. */
    (t) => [
      ownerForeignKey("purchase_groups", t.userId),
      unique("purchase_groups_id_user_id_key").on(t.id, t.userId),
      check(
        "purchase_groups_title",
        sql`${t.title}=btrim(${t.title}) and char_length(${t.title}) between 1 and 100`,
      ),
      check(
        "purchase_groups_state",
        sql`${t.deletedAt} is null or ${t.unlinkedAt} is null`,
      ),
      ...versionTimeChecks("purchase_groups", t, t.deletedAt),
    ],
  )
  .enableRLS();
export const ledgerPurchaseMembers = appLedger
  .table(
    "purchase_group_members",
    {
      userId: uuid("user_id").notNull(),
      purchaseGroupId: uuid("purchase_group_id").notNull(),
      transactionId: uuid("transaction_id").notNull(),
    },
    /** @param t Membership. @returns A transaction belongs to only one purchase; every FK binds the owner. */
    (t) => [
      primaryKey({ columns: [t.purchaseGroupId, t.transactionId, t.userId] }),
      unique("purchase_group_members_transaction_id_user_id_key").on(
        t.transactionId,
        t.userId,
      ),
      foreignKey({
        columns: [t.purchaseGroupId, t.userId],
        foreignColumns: [ledgerPurchaseGroups.id, ledgerPurchaseGroups.userId],
      }),
      foreignKey({
        columns: [t.transactionId, t.userId],
        foreignColumns: [ledgerTransactions.id, ledgerTransactions.userId],
      }),
    ],
  )
  .enableRLS();
export const ledgerRefundAllocations = appLedger
  .table(
    "refund_allocations",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      userId: uuid("user_id").notNull(),
      purchaseGroupId: uuid("purchase_group_id").notNull(),
      expenseTransactionId: uuid("expense_transaction_id").notNull(),
      incomeTransactionId: uuid("income_transaction_id").notNull(),
      amountKrw: bigint("amount_krw", { mode: "bigint" }).notNull(),
      component: text("component", { enum: ["refund", "compensation"] }),
    },
    /** @param t Allocation. @returns N:M endpoints must belong to this same purchase and owner. */
    (t) => [
      foreignKey({
        columns: [t.purchaseGroupId, t.expenseTransactionId, t.userId],
        foreignColumns: [
          ledgerPurchaseMembers.purchaseGroupId,
          ledgerPurchaseMembers.transactionId,
          ledgerPurchaseMembers.userId,
        ],
      }),
      foreignKey({
        columns: [t.purchaseGroupId, t.incomeTransactionId, t.userId],
        foreignColumns: [
          ledgerPurchaseMembers.purchaseGroupId,
          ledgerPurchaseMembers.transactionId,
          ledgerPurchaseMembers.userId,
        ],
      }),
      check(
        "refund_allocations_amount",
        sql`${t.amountKrw} between 1 and 9007199254740991`,
      ),
      check(
        "refund_allocations_distinct",
        sql`${t.expenseTransactionId}<>${t.incomeTransactionId}`,
      ),
      check(
        "refund_allocations_component",
        sql`${t.component} is null or ${t.component} in ('refund','compensation')`,
      ),
      uniqueIndex("refund_allocation_component").on(
        t.userId,
        t.purchaseGroupId,
        t.expenseTransactionId,
        t.incomeTransactionId,
        sql`coalesce(${t.component},'unspecified')`,
      ),
      index("refund_allocations_income").on(t.userId, t.incomeTransactionId),
    ],
  )
  .enableRLS();
export const ledgerTrashBatches = appLedger
  .table(
    "transaction_trash_batches",
    {
      id: uuid("id").primaryKey().defaultRandom(),
      userId: uuid("user_id").notNull(),
      deletedAt: timestamp("deleted_at", { withTimezone: true })
        .notNull()
        .defaultNow(),
      restoredAt: timestamp("restored_at", { withTimezone: true }),
      version: bigint("version", { mode: "bigint" }).notNull().default(1n),
      transferLinkId: uuid("transfer_link_id"),
      purchaseGroupId: uuid("purchase_group_id"),
      relationVersion: bigint("relation_version", { mode: "bigint" }),
    },
    /** @param t Batch. @returns Exact relation identity and strict thirty-day recovery bounds. */
    (t) => [
      ownerForeignKey("transaction_trash_batches", t.userId),
      unique("transaction_trash_batches_id_user_id_key").on(t.id, t.userId),
      foreignKey({
        columns: [t.transferLinkId, t.userId],
        foreignColumns: [ledgerTransferLinks.id, ledgerTransferLinks.userId],
      }),
      foreignKey({
        columns: [t.purchaseGroupId, t.userId],
        foreignColumns: [ledgerPurchaseGroups.id, ledgerPurchaseGroups.userId],
      }),
      check(
        "trash_relation_count",
        sql`num_nonnulls(${t.transferLinkId},${t.purchaseGroupId})<=1`,
      ),
      check(
        "trash_relation_version",
        sql`(${t.relationVersion} is null)=(${t.transferLinkId} is null and ${t.purchaseGroupId} is null)`,
      ),
      check(
        "trash_version",
        sql`${t.version} between 1 and 9007199254740991 and (${t.relationVersion} is null or ${t.relationVersion} between 1 and 9007199254740991)`,
      ),
      check(
        "trash_time",
        sql`isfinite(${t.deletedAt}) and (${t.restoredAt} is null or (isfinite(${t.restoredAt}) and ${t.restoredAt}>=${t.deletedAt} and ${t.restoredAt}<${t.deletedAt}+interval '30 days'))`,
      ),
      uniqueIndex("trash_active_transfer")
        .on(t.userId, t.transferLinkId)
        .where(sql`${t.restoredAt} is null`),
      uniqueIndex("trash_active_purchase")
        .on(t.userId, t.purchaseGroupId)
        .where(sql`${t.restoredAt} is null`),
      index("trash_owner_time")
        .on(t.userId, t.deletedAt.desc(), t.id)
        .where(sql`${t.restoredAt} is null`),
    ],
  )
  .enableRLS();
export const ledgerTrashItems = appLedger
  .table(
    "transaction_trash_items",
    {
      userId: uuid("user_id").notNull(),
      batchId: uuid("batch_id").notNull(),
      transactionId: uuid("transaction_id").notNull(),
      deletedVersion: bigint("deleted_version", { mode: "bigint" }).notNull(),
    },
    /** @param t Saved scope. @returns Owner-bound original IDs and immutable deletion versions. */
    (t) => [
      primaryKey({ columns: [t.batchId, t.transactionId, t.userId] }),
      foreignKey({
        columns: [t.batchId, t.userId],
        foreignColumns: [ledgerTrashBatches.id, ledgerTrashBatches.userId],
      }),
      foreignKey({
        columns: [t.transactionId, t.userId],
        foreignColumns: [ledgerTransactions.id, ledgerTransactions.userId],
      }),
      check(
        "trash_item_version",
        sql`${t.deletedVersion} between 1 and 9007199254740991`,
      ),
      index("trash_items_transaction").on(t.userId, t.transactionId),
    ],
  )
  .enableRLS();
