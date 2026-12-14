import type {
  CreateTransferLinkInput,
  UnlinkRelationInput,
} from "@account-book/contracts";
import type { DbClient } from "../core/user-database.js";
import { CoreError } from "../core/core-error.js";
import {
  assertUnlinked,
  conflict,
  lockTransactions,
  sameIds,
} from "./relation-input.js";
import { readTransfer } from "./relation-mapping.js";

/** @param client Locked-owner transaction. @param userId Owner. @param value Existing expense/income and principal. @returns Link, never a fabricated counterpart. */
export async function createTransfer(
  client: DbClient,
  userId: string,
  value: CreateTransferLinkInput,
) {
  const rows = await lockTransactions(client, userId, [
    value.expense,
    value.income,
  ]);
  const expense = rows.find((row) => row.id === value.expense.id)!,
    income = rows.find((row) => row.id === value.income.id)!;
  if (
    expense.kind !== "expense" ||
    income.kind !== "income" ||
    !expense.accountId ||
    !income.accountId ||
    expense.accountId === income.accountId ||
    income.amountKrw !== value.principalKrw ||
    expense.amountKrw < value.principalKrw
  )
    throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
  await assertUnlinked(
    client,
    userId,
    rows.map((row) => row.id),
  );
  const result = await client.query(
    "insert into finance.transfer_links(user_id,expense_transaction_id,income_transaction_id,principal_krw) values($1,$2,$3,$4) returning id",
    [userId, expense.id, income.id, value.principalKrw],
  );
  return readTransfer(client, userId, result.rows[0].id);
}
/** @param client Locked-owner connection. @param userId Owner. @param id Link ID. @param value Exact versions. @returns Removed relation ID; actual transactions survive unchanged. */
export async function unlinkTransfer(
  client: DbClient,
  userId: string,
  id: string,
  value: UnlinkRelationInput,
) {
  const link = await readTransfer(client, userId, id);
  if (
    link.version !== value.expectedVersion ||
    !sameIds(
      value.transactions.map((row) => row.id),
      link.transactions.map((row) => row.id),
    )
  )
    throw conflict();
  await lockTransactions(client, userId, value.transactions);
  await client.query(
    "update finance.transfer_links set unlinked_at=clock_timestamp() where user_id=$1 and id=$2",
    [userId, id],
  );
  return { id };
}
