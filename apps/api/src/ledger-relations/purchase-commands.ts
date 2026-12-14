import type {
  CreatePurchaseGroupInput,
  UpdatePurchaseGroupInput,
  UnlinkRelationInput,
  Transaction,
  RefundAllocation,
} from "@account-book/contracts";
import type { DbClient } from "../core/user-database.js";
import { CoreError } from "../core/core-error.js";
import {
  assertUnlinked,
  conflict,
  lockTransactions,
  sameIds,
} from "./relation-input.js";
import { readPurchase } from "./relation-mapping.js";

/** @param rows Real members. @param allocations Refund splits. @param approved Explicit excess-compensation consent. */
function validatePurchase(
  rows: Transaction[],
  allocations: RefundAllocation[],
  approved: boolean,
) {
  const expenses = rows.filter((row) => row.kind === "expense");
  if (!expenses.length) throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
  const totals = new Map<string, bigint>();
  for (const allocation of allocations) {
    const expense = rows.find(
        (row) => row.id === allocation.expenseTransactionId,
      ),
      income = rows.find((row) => row.id === allocation.incomeTransactionId);
    if (expense?.kind !== "expense" || income?.kind !== "income")
      throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
    totals.set(
      income.id,
      (totals.get(income.id) ?? 0n) + BigInt(allocation.amountKrw),
    );
  }
  for (const [id, amount] of totals)
    if (amount > BigInt(rows.find((row) => row.id === id)!.amountKrw))
      throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
  const allocated = [...totals.values()].reduce(
      (sum, amount) => sum + amount,
      0n,
    ),
    spent = expenses.reduce((sum, row) => sum + BigInt(row.amountKrw), 0n);
  if (allocated > spent && !approved)
    throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
}
/** @param client Owner-locked connection. @param userId Owner. @param id Group. @param value Complete membership and allocation replacement. */
async function insertMembers(
  client: DbClient,
  userId: string,
  id: string,
  value: CreatePurchaseGroupInput,
) {
  await client.query(
    "insert into finance.purchase_group_members(user_id,purchase_group_id,transaction_id) select $1,$2,id from unnest($3::uuid[]) as id order by id",
    [userId, id, value.transactions.map((item) => item.id)],
  );
  if (value.allocations.length)
    await client.query(
      `insert into finance.refund_allocations(user_id,purchase_group_id,expense_transaction_id,income_transaction_id,amount_krw,component)
    select $1,$2,expense,income,amount,component from unnest($3::uuid[],$4::uuid[],$5::bigint[],$6::text[]) as a(expense,income,amount,component)`,
      [
        userId,
        id,
        value.allocations.map((item) => item.expenseTransactionId),
        value.allocations.map((item) => item.incomeTransactionId),
        value.allocations.map((item) => item.amountKrw),
        value.allocations.map((item) => item.component ?? null),
      ],
    );
}
/** @param client Owner-locked connection. @param userId Owner. @param value Existing transactions and N:M allocations. @returns One isolated purchase. */
export async function createPurchase(
  client: DbClient,
  userId: string,
  value: CreatePurchaseGroupInput,
) {
  const rows = await lockTransactions(client, userId, value.transactions);
  await assertUnlinked(
    client,
    userId,
    rows.map((row) => row.id),
  );
  validatePurchase(rows, value.allocations, value.excessCompensationConfirmed);
  const row = (
    await client.query(
      "insert into finance.purchase_groups(user_id,title,excess_compensation_confirmed) values($1,$2,$3) returning id",
      [userId, value.title, value.excessCompensationConfirmed],
    )
  ).rows[0];
  await insertMembers(client, userId, row.id, value);
  return readPurchase(client, userId, row.id);
}
/** @param client Owner-locked connection. @param userId Owner. @param id Group ID. @param value Group version and old/new transaction versions. @returns Atomically replaced group. */
export async function replacePurchase(
  client: DbClient,
  userId: string,
  id: string,
  value: UpdatePurchaseGroupInput,
) {
  const group = await readPurchase(client, userId, id);
  if (
    group.version !== value.expectedVersion ||
    !sameIds(
      group.transactions.map((row) => row.id),
      value.previousTransactions.map((row) => row.id),
    )
  )
    throw conflict();
  const versions = new Map(
    value.previousTransactions.map((item) => [item.id, item]),
  );
  for (const item of value.transactions) {
    if (
      versions.has(item.id) &&
      versions.get(item.id)!.expectedVersion !== item.expectedVersion
    )
      throw conflict();
    versions.set(item.id, item);
  }
  const locked = await lockTransactions(client, userId, [...versions.values()]);
  const members = locked.filter((row) =>
    value.transactions.some((item) => item.id === row.id),
  );
  await assertUnlinked(
    client,
    userId,
    members.map((row) => row.id),
    id,
  );
  validatePurchase(
    members,
    value.allocations,
    value.excessCompensationConfirmed,
  );
  await client.query(
    "delete from finance.refund_allocations where user_id=$1 and purchase_group_id=$2",
    [userId, id],
  );
  await client.query(
    "delete from finance.purchase_group_members where user_id=$1 and purchase_group_id=$2",
    [userId, id],
  );
  await client.query(
    "update finance.purchase_groups set title=$3,excess_compensation_confirmed=$4 where user_id=$1 and id=$2",
    [userId, id, value.title, value.excessCompensationConfirmed],
  );
  await insertMembers(client, userId, id, value);
  return readPurchase(client, userId, id);
}
/** @param client Owner-locked connection. @param userId Owner. @param id Group. @param value Full group/member versions. @returns Removed relation, preserving every real transaction. */
export async function unlinkPurchase(
  client: DbClient,
  userId: string,
  id: string,
  value: UnlinkRelationInput,
) {
  const group = await readPurchase(client, userId, id);
  if (
    group.version !== value.expectedVersion ||
    !sameIds(
      group.transactions.map((row) => row.id),
      value.transactions.map((row) => row.id),
    )
  )
    throw conflict();
  await lockTransactions(client, userId, value.transactions);
  await client.query(
    "delete from finance.refund_allocations where user_id=$1 and purchase_group_id=$2",
    [userId, id],
  );
  await client.query(
    "delete from finance.purchase_group_members where user_id=$1 and purchase_group_id=$2",
    [userId, id],
  );
  await client.query(
    "update finance.purchase_groups set unlinked_at=clock_timestamp() where user_id=$1 and id=$2",
    [userId, id],
  );
  return { id };
}
