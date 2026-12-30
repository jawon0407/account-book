import type {
  RelationTransactionVersion,
  Transaction,
} from "@account-book/contracts";
import type { DbClient } from "../core/user-database.js";
import { CoreError } from "../core/core-error.js";
import { transaction } from "../transactions/transaction-mapping.js";

/** @returns A conflict that never discloses another owner's data. */
export function conflict() {
  return new CoreError("LEDGER_VERSION_CONFLICT", 409);
}
/** @param client User-scoped connection. @param userId Authenticated owner. User lock precedes transaction and relation locks. */
export async function lockOwner(client: DbClient, userId: string) {
  await client.query(
    'select user_id from "user".users where user_id=$1 for update',
    [userId],
  );
}
/** @param client User connection. @param userId Owner. @param versions Exact transaction versions. @param deleted Whether deleted rows are expected. @returns Locked transactions in stable ID order. */
export async function lockTransactions(
  client: DbClient,
  userId: string,
  versions: RelationTransactionVersion[],
  deleted = false,
): Promise<Transaction[]> {
  const result = await client.query(
    `select *,occurred_on::text as occurred_on from finance.transaction_history where user_id=$1 and id=any($2::uuid[]) order by id for update`,
    [userId, versions.map((item) => item.id)],
  );
  if (result.rows.length !== versions.length)
    throw new CoreError("LEDGER_NOT_FOUND", 404);
  const rows = result.rows.map(transaction);
  for (const row of rows) {
    if (
      (row.deletedAt !== null) !== deleted ||
      row.version !==
        versions.find((item) => item.id === row.id)?.expectedVersion
    )
      throw conflict();
    if (row.kind !== "expense" && row.kind !== "income")
      throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
  }
  return rows;
}
/** @param left Expected IDs. @param right Actual IDs. @returns Whether scopes have identical unique members. */
export function sameIds(left: readonly string[], right: readonly string[]) {
  return (
    left.length === right.length &&
    new Set(left).size === left.length &&
    [...left].sort().every((id, index) => id === [...right].sort()[index])
  );
}
/** Includes live transfer links and reserved purchase members, including recoverable trash. */
export async function hasLedgerLink(
  client: DbClient,
  userId: string,
  ids: string[],
  allowedGroup?: string,
) {
  const result = await client.query(
    `select 1 from finance.transfer_links where user_id=$1 and unlinked_at is null and (expense_transaction_id=any($2::uuid[]) or income_transaction_id=any($2::uuid[]))
    union all select 1 from finance.purchase_group_members where user_id=$1 and transaction_id=any($2::uuid[]) and ($3::uuid is null or purchase_group_id<>$3) limit 1`,
    [userId, ids, allowedGroup ?? null],
  );
  return Boolean(result.rowCount);
}
/** @param client User connection. @param userId Owner. @param ids Candidate members. @param allowedGroup Existing group being replaced. Reject overlapping semantics, including reserved trash members. */
export async function assertUnlinked(
  client: DbClient,
  userId: string,
  ids: string[],
  allowedGroup?: string,
) {
  if (await hasLedgerLink(client, userId, ids, allowedGroup)) throw conflict();
}
/** @param rows Transaction snapshots. @returns Expected-version list for scope comparisons. */
export function versionsOf(rows: Transaction[]) {
  return rows.map((row) => ({ id: row.id, expectedVersion: row.version }));
}
