import {
  PurchaseGroupSchema,
  TransferLinkSchema,
  TransactionTrashBatchSchema,
} from "@account-book/contracts";
import type { DbClient } from "../core/user-database.js";
import { isoTimestamp, safeInteger } from "../core/serialization.js";
import { CoreError } from "../core/core-error.js";
import { transaction } from "../transactions/transaction-mapping.js";

/** @param client User connection. @param userId Owner. @param ids Transaction IDs. @returns Original transaction snapshots without date fabrication. */
export async function readTransactions(
  client: DbClient,
  userId: string,
  ids: string[],
) {
  return (
    await client.query(
      "select *,occurred_on::text as occurred_on from finance.transaction_history where user_id=$1 and id=any($2::uuid[]) order by id",
      [userId, ids],
    )
  ).rows.map(transaction);
}
/** @param client User connection. @param userId Owner. @param id Transfer ID. @returns Active link and its two real transactions. */
export async function readTransfer(
  client: DbClient,
  userId: string,
  id: string,
) {
  const row = (
    await client.query(
      "select * from finance.transfer_links where user_id=$1 and id=$2 and deleted_at is null and unlinked_at is null",
      [userId, id],
    )
  ).rows[0];
  if (!row) throw new CoreError("LEDGER_NOT_FOUND", 404);
  const transactions = await readTransactions(client, userId, [
    row.expense_transaction_id,
    row.income_transaction_id,
  ]);
  const expense = transactions.find(
    (item) => item.id === row.expense_transaction_id,
  )!;
  return TransferLinkSchema.parse({
    id: row.id,
    version: safeInteger(row.version),
    expenseTransactionId: row.expense_transaction_id,
    incomeTransactionId: row.income_transaction_id,
    principalKrw: safeInteger(row.principal_krw),
    feeKrw: safeInteger(BigInt(expense.amountKrw) - BigInt(row.principal_krw)),
    transactions,
  });
}
/** @param client User connection. @param userId Owner. @param id Purchase ID. @returns Membership plus N:M allocations. */
export async function readPurchase(
  client: DbClient,
  userId: string,
  id: string,
) {
  const row = (
    await client.query(
      "select * from finance.purchase_groups where user_id=$1 and id=$2 and deleted_at is null and unlinked_at is null",
      [userId, id],
    )
  ).rows[0];
  if (!row) throw new CoreError("LEDGER_NOT_FOUND", 404);
  const members = (
    await client.query(
      "select transaction_id from finance.purchase_group_members where user_id=$1 and purchase_group_id=$2 order by transaction_id",
      [userId, id],
    )
  ).rows;
  const allocations = (
    await client.query(
      "select * from finance.refund_allocations where user_id=$1 and purchase_group_id=$2 order by expense_transaction_id,income_transaction_id,component",
      [userId, id],
    )
  ).rows.map((item) => ({
    expenseTransactionId: item.expense_transaction_id,
    incomeTransactionId: item.income_transaction_id,
    amountKrw: safeInteger(item.amount_krw),
    component: item.component,
  }));
  return PurchaseGroupSchema.parse({
    id: row.id,
    version: safeInteger(row.version),
    title: row.title,
    excessCompensationConfirmed: row.excess_compensation_confirmed,
    transactions: await readTransactions(
      client,
      userId,
      members.map((item) => item.transaction_id),
    ),
    allocations,
  });
}
/** @param client User connection. @param userId Owner. @param id Batch ID. @returns Exact saved scope and deadline; expired batches are not made restorable. */
export async function readTrash(client: DbClient, userId: string, id: string) {
  const row = (
    await client.query(
      "select *,deleted_at+interval '30 days' as restore_until from finance.transaction_trash_batches where user_id=$1 and id=$2",
      [userId, id],
    )
  ).rows[0];
  if (!row) throw new CoreError("LEDGER_NOT_FOUND", 404);
  const items = (
    await client.query(
      "select transaction_id from finance.transaction_trash_items where user_id=$1 and batch_id=$2 order by transaction_id",
      [userId, id],
    )
  ).rows;
  const relation = row.transfer_link_id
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
      : null;
  return TransactionTrashBatchSchema.parse({
    id: row.id,
    version: safeInteger(row.version),
    deletedAt: isoTimestamp(row.deleted_at),
    restoreUntil: isoTimestamp(row.restore_until),
    restoredAt: row.restored_at === null ? null : isoTimestamp(row.restored_at),
    transactions: await readTransactions(
      client,
      userId,
      items.map((item) => item.transaction_id),
    ),
    relation,
  });
}
