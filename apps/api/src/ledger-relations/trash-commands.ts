import {
  TransactionTrashPreviewSchema,
  type DeleteTransactionBundleInput,
  type RestoreTransactionBundleInput,
} from "@account-book/contracts";
import type { DbClient } from "../core/user-database.js";
import { CoreError } from "../core/core-error.js";
import { safeInteger } from "../core/serialization.js";
import {
  conflict,
  lockTransactions,
  sameIds,
  versionsOf,
} from "./relation-input.js";
import { readTransactions, readTrash } from "./relation-mapping.js";

/** @param client Owner-locked connection. @param userId Owner. @param transactionId Root transaction. @returns Exactly one purchase, transfer, or unlinked transaction; never a transitive graph walk. */
export async function previewTrash(
  client: DbClient,
  userId: string,
  transactionId: string,
) {
  const root = (await readTransactions(client, userId, [transactionId]))[0];
  if (!root || root.deletedAt) throw new CoreError("LEDGER_NOT_FOUND", 404);
  if (root.kind !== "income" && root.kind !== "expense")
    throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
  const purchase = (
    await client.query(
      "select p.id,p.version from finance.purchase_groups p join finance.purchase_group_members m on m.purchase_group_id=p.id and m.user_id=p.user_id where p.user_id=$1 and m.transaction_id=$2 and p.deleted_at is null and p.unlinked_at is null",
      [userId, transactionId],
    )
  ).rows[0];
  const transfer = (
    await client.query(
      "select * from finance.transfer_links where user_id=$1 and deleted_at is null and unlinked_at is null and (expense_transaction_id=$2 or income_transaction_id=$2)",
      [userId, transactionId],
    )
  ).rows[0];
  if (purchase && transfer) throw conflict();
  const ids = purchase
    ? (
        await client.query(
          "select transaction_id from finance.purchase_group_members where user_id=$1 and purchase_group_id=$2 order by transaction_id",
          [userId, purchase.id],
        )
      ).rows.map((row) => row.transaction_id)
    : transfer
      ? [transfer.expense_transaction_id, transfer.income_transaction_id]
      : [transactionId];
  const rows = await readTransactions(client, userId, ids);
  if (rows.some((row) => row.deletedAt !== null)) throw conflict();
  const relation = purchase
    ? {
        kind: "purchase",
        id: purchase.id,
        expectedVersion: safeInteger(purchase.version),
      }
    : transfer
      ? {
          kind: "transfer",
          id: transfer.id,
          expectedVersion: safeInteger(transfer.version),
        }
      : null;
  return TransactionTrashPreviewSchema.parse({
    transactionId,
    transactions: versionsOf(rows),
    relation,
  });
}
/** @param client Owner-locked connection. @param userId Owner. @param value Exact preview acknowledged by the user. @returns Atomic recoverable deletion batch. */
export async function deleteBundle(
  client: DbClient,
  userId: string,
  value: DeleteTransactionBundleInput,
) {
  const current = await previewTrash(client, userId, value.transactionId);
  if (
    !sameIds(
      current.transactions.map((row) => row.id),
      value.transactions.map((row) => row.id),
    ) ||
    current.relation?.id !== value.relation?.id ||
    current.relation?.kind !== value.relation?.kind ||
    current.relation?.expectedVersion !== value.relation?.expectedVersion
  )
    throw conflict();
  await lockTransactions(client, userId, value.transactions);
  const relation = current.relation;
  const batch = (
    await client.query(
      "insert into finance.transaction_trash_batches(user_id,transfer_link_id,purchase_group_id,relation_version) values($1,$2,$3,$4) returning id",
      [
        userId,
        relation?.kind === "transfer" ? relation.id : null,
        relation?.kind === "purchase" ? relation.id : null,
        relation ? relation.expectedVersion + 1 : null,
      ],
    )
  ).rows[0];
  await client.query(
    `insert into finance.transaction_trash_items(user_id,batch_id,transaction_id,deleted_version)
    select $1,$2,t.id,t.version+1 from finance.transaction_history t where t.user_id=$1 and t.id=any($3::uuid[])`,
    [userId, batch.id, value.transactions.map((row) => row.id)],
  );
  if (relation) {
    const table =
      relation.kind === "transfer" ? "transfer_links" : "purchase_groups";
    await client.query(
      `update finance.${table} set deleted_at=(select deleted_at from finance.transaction_trash_batches where user_id=$1 and id=$3) where user_id=$1 and id=$2`,
      [userId, relation.id, batch.id],
    );
  }
  await client.query(
    "update finance.transaction_history set deleted_at=(select deleted_at from finance.transaction_trash_batches where user_id=$1 and id=$2) where user_id=$1 and id=any($3::uuid[])",
    [userId, batch.id, value.transactions.map((row) => row.id)],
  );
  return readTrash(client, userId, batch.id);
}
/** @param client Owner-locked connection. @param userId Owner. @param id Batch ID. @param value Expected batch version. @returns Entire restored batch using original IDs and dates. */
export async function restoreBundle(
  client: DbClient,
  userId: string,
  id: string,
  value: RestoreTransactionBundleInput,
) {
  const batch = (
    await client.query(
      "select *,clock_timestamp()<deleted_at+interval '30 days' as restorable from finance.transaction_trash_batches where user_id=$1 and id=$2",
      [userId, id],
    )
  ).rows[0];
  if (!batch) throw new CoreError("LEDGER_NOT_FOUND", 404);
  if (
    safeInteger(batch.version) !== value.expectedVersion ||
    batch.restored_at !== null ||
    batch.restorable !== true
  )
    throw conflict();
  const items = (
    await client.query(
      `select x.transaction_id,x.deleted_version,t.deleted_at=b.deleted_at as same_deletion from finance.transaction_trash_items x
    join finance.transaction_trash_batches b on (b.id,b.user_id)=(x.batch_id,x.user_id)
    join finance.transaction_history t on (t.id,t.user_id)=(x.transaction_id,x.user_id)
    where x.user_id=$1 and x.batch_id=$2 order by x.transaction_id`,
      [userId, id],
    )
  ).rows;
  if (!items.length || items.some((row) => row.same_deletion !== true))
    throw conflict();
  await lockTransactions(
    client,
    userId,
    items.map((row) => ({
      id: row.transaction_id,
      expectedVersion: safeInteger(row.deleted_version),
    })),
    true,
  );
  const relationId = batch.transfer_link_id ?? batch.purchase_group_id;
  const table = batch.transfer_link_id ? "transfer_links" : "purchase_groups";
  if (relationId) {
    const relation = (
      await client.query(
        `select version,deleted_at,unlinked_at,deleted_at=(select deleted_at from finance.transaction_trash_batches where user_id=$1 and id=$3) as same_deletion from finance.${table} where user_id=$1 and id=$2 for update`,
        [userId, relationId, id],
      )
    ).rows[0];
    if (
      !relation ||
      relation.unlinked_at !== null ||
      relation.same_deletion !== true ||
      safeInteger(relation.version) !== safeInteger(batch.relation_version)
    )
      throw conflict();
    const ids = batch.transfer_link_id
      ? (
          await client.query(
            "select expense_transaction_id as id from finance.transfer_links where user_id=$1 and id=$2 union all select income_transaction_id from finance.transfer_links where user_id=$1 and id=$2",
            [userId, relationId],
          )
        ).rows.map((row) => row.id)
      : (
          await client.query(
            "select transaction_id as id from finance.purchase_group_members where user_id=$1 and purchase_group_id=$2",
            [userId, relationId],
          )
        ).rows.map((row) => row.id);
    if (
      !sameIds(
        ids,
        items.map((row) => row.transaction_id),
      )
    )
      throw conflict();
  }
  await client.query(
    "update finance.transaction_trash_batches set restored_at=clock_timestamp() where user_id=$1 and id=$2",
    [userId, id],
  );
  if (relationId)
    await client.query(
      `update finance.${table} set deleted_at=null where user_id=$1 and id=$2`,
      [userId, relationId],
    );
  await client.query(
    "update finance.transaction_history set deleted_at=null where user_id=$1 and id=any($2::uuid[])",
    [userId, items.map((row) => row.transaction_id)],
  );
  return readTrash(client, userId, id);
}
