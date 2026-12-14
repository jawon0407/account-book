import {
  RelationListQuerySchema,
  TrashListQuerySchema,
  TransferLinkListSchema,
  PurchaseGroupListSchema,
  TransactionTrashListSchema,
  type RelationListQuery,
  type TrashListQuery,
} from "@account-book/contracts";
import type { DbClient } from "../core/user-database.js";
import { input } from "../core/validation.js";
import { isoTimestamp, safeInteger } from "../core/serialization.js";

/** UUID keysets do not depend on the cursor row still existing. Only one bounded summary page is read. */
export async function listTransfers(
  client: DbClient,
  userId: string,
  raw: RelationListQuery,
) {
  const value = input(RelationListQuerySchema, raw),
    limit = value.limit ?? 20;
  const rows = (
    await client.query(
      `select l.id,l.version,l.expense_transaction_id,l.income_transaction_id,l.principal_krw,
    t.amount_krw-l.principal_krw as fee_krw from finance.transfer_links l
    join finance.transaction_history t on t.id=l.expense_transaction_id and t.user_id=l.user_id
    where l.user_id=$1 and l.deleted_at is null and l.unlinked_at is null
    and ($2::uuid is null or l.id>$2) and ($3::uuid is null or l.expense_transaction_id=$3 or l.income_transaction_id=$3)
    order by l.id limit $4`,
      [userId, value.cursor ?? null, value.transactionId ?? null, limit + 1],
    )
  ).rows;
  return TransferLinkListSchema.parse({
    items: rows.slice(0, limit).map((row) => ({
      id: row.id,
      version: safeInteger(row.version),
      expenseTransactionId: row.expense_transaction_id,
      incomeTransactionId: row.income_transaction_id,
      principalKrw: safeInteger(row.principal_krw),
      feeKrw: safeInteger(row.fee_krw),
    })),
    nextCursor: rows.length > limit ? rows[limit - 1]!.id : null,
  });
}

/** Membership/allocations are counted only for the bounded header page; full snapshots are detail-only. */
export async function listPurchases(
  client: DbClient,
  userId: string,
  raw: RelationListQuery,
) {
  const value = input(RelationListQuerySchema, raw),
    limit = value.limit ?? 20;
  const rows = (
    await client.query(
      `with page as (
    select g.id,g.user_id,g.version,g.title,g.excess_compensation_confirmed from finance.purchase_groups g
    where g.user_id=$1 and g.deleted_at is null and g.unlinked_at is null and ($2::uuid is null or g.id>$2)
    and ($3::uuid is null or exists(select 1 from finance.purchase_group_members m where m.user_id=g.user_id and m.purchase_group_id=g.id and m.transaction_id=$3))
    order by g.id limit $4)
    select page.*,(select count(*) from finance.purchase_group_members m where m.user_id=page.user_id and m.purchase_group_id=page.id) as transaction_count,
    (select count(*) from finance.refund_allocations a where a.user_id=page.user_id and a.purchase_group_id=page.id) as allocation_count
    from page order by id`,
      [userId, value.cursor ?? null, value.transactionId ?? null, limit + 1],
    )
  ).rows;
  return PurchaseGroupListSchema.parse({
    items: rows.slice(0, limit).map((row) => ({
      id: row.id,
      version: safeInteger(row.version),
      title: row.title,
      excessCompensationConfirmed: row.excess_compensation_confirmed,
      transactionCount: safeInteger(row.transaction_count),
      allocationCount: safeInteger(row.allocation_count),
    })),
    nextCursor: rows.length > limit ? rows[limit - 1]!.id : null,
  });
}

/** Server expiry is authoritative; no transaction text is expanded during a trash list read. */
export async function listTrash(
  client: DbClient,
  userId: string,
  raw: TrashListQuery,
) {
  const value = input(TrashListQuerySchema, raw),
    limit = value.limit ?? 20;
  const rows = (
    await client.query(
      `with page as (
    select b.*,b.deleted_at+interval '30 days' as restore_until from finance.transaction_trash_batches b
    where b.user_id=$1 and b.restored_at is null and clock_timestamp()<b.deleted_at+interval '30 days'
    and ($2::uuid is null or b.id>$2) order by b.id limit $3)
    select page.*,(select count(*) from finance.transaction_trash_items i where i.user_id=page.user_id and i.batch_id=page.id) as transaction_count
    from page order by id`,
      [userId, value.cursor ?? null, limit + 1],
    )
  ).rows;
  return TransactionTrashListSchema.parse({
    items: rows.slice(0, limit).map((row) => ({
      id: row.id,
      version: safeInteger(row.version),
      deletedAt: isoTimestamp(row.deleted_at),
      restoreUntil: isoTimestamp(row.restore_until),
      restoredAt: null,
      transactionCount: safeInteger(row.transaction_count),
      relation: row.transfer_link_id
        ? {
            kind: "transfer",
            id: row.transfer_link_id,
            expectedVersion: safeInteger(row.relation_version),
          }
        : row.purchase_group_id
          ? {
              kind: "purchase",
              id: row.purchase_group_id,
              expectedVersion: safeInteger(row.relation_version),
            }
          : null,
    })),
    nextCursor: rows.length > limit ? rows[limit - 1]!.id : null,
  });
}
