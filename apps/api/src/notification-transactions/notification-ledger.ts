import type { NotificationProposal } from "@account-book/contracts";
import type { DbClient } from "../core/user-database.js";
import { unavailable } from "../core/core-error.js";
import { resolveClassification } from "../classification-rules/classification-rules.repository.js";
import { hasLedgerLink } from "../ledger-relations/relation-input.js";

/** Updates a just-linked, locked original once. Related rows keep their existing account. */
export async function enrichLinkedNotification(
  client: DbClient,
  userId: string,
  transactionId: string,
  time: NotificationProposal["time"],
  matchedBankAccount: string | null,
) {
  const accountId =
    matchedBankAccount && !(await hasLedgerLink(client, userId, [transactionId]))
      ? matchedBankAccount
      : null;
  const updated = await client.query<{ fill_account: boolean; account_resolution: string | null }>(
    `with changes as (
      select id,
        account_id is null and account_resolution='no_match' and $9::uuid is not null as fill_account,
        time_source='device_received' and ($6::text='notification' or
          ($6::text='device_received' and $4::timestamptz<occurred_at)) as improve_time
      from finance.transaction_history
      where user_id=$1 and id=$2 and version=1 and deleted_at is null
    )
    update finance.transaction_history t set
      account_id=case when c.fill_account then $9::uuid else t.account_id end,
      occurred_on=case when c.improve_time then $3::date else t.occurred_on end,
      occurred_at=case when c.improve_time then $4::timestamptz else t.occurred_at end,
      time_precision=case when c.improve_time then $5 else t.time_precision end,
      time_source=case when c.improve_time then $6 else t.time_source end,
      source_time_zone=case when c.improve_time then $7 else t.source_time_zone end,
      ledger_time_zone=case when c.improve_time then $8 else t.ledger_time_zone end
    from changes c where t.user_id=$1 and t.id=c.id and t.version=1
      and (c.fill_account or c.improve_time)
    returning c.fill_account,t.account_resolution`,
    [
      userId, transactionId, time.occurredOn, time.occurredAt, time.precision,
      time.source, time.sourceTimeZone, time.ledgerTimeZone, accountId,
    ],
  );
  // A deployment missing the trigger must not keep an account without its verified reason.
  if (updated.rows.some(row => row.fill_account && row.account_resolution !== "matched"))
    throw unavailable();
}
/** 판독 거래/확정된 별개 후보만 삽입한다. 이미 존재하는 사용자 거래는 수정하지 않는다. */
export async function insertNotificationLedger(
  client: DbClient,
  userId: string,
  value: NotificationProposal,
  sourceApp?: string,
): Promise<string> {
  let accountId = value.accountId,
    reason = value.accountResolution;
  if (accountId) {
    const active = await client.query(
      "select id from finance.accounts where user_id=$1 and id=$2 and archived_at is null for update",
      [userId, accountId],
    );
    if (!active.rowCount) {
      accountId = null;
      reason = "archived";
    }
  }
  const t = value.time;
  const classification = sourceApp
    ? await resolveClassification(client, userId, {
        kind: value.type,
        amountKrw: value.amountKrw,
        counterpartyName: value.counterpartyName,
        accountId,
        sourceApp,
        time: t,
      })
    : null;
  const result = await client.query(
    `insert into finance.transaction_history
 (user_id,kind,amount_krw,occurred_on,counterparty_name,occurred_at,time_precision,time_source,source_time_zone,ledger_time_zone,account_id,account_resolution,category_id,classification_rule_id,classification_rule_version)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id`,
    [
      userId,
      value.type,
      value.amountKrw,
      t.occurredOn,
      value.counterpartyName,
      t.occurredAt,
      t.precision,
      t.source,
      t.sourceTimeZone,
      t.ledgerTimeZone,
      accountId,
      reason,
      classification?.categoryId ?? null,
      classification?.ruleId ?? null,
      classification?.ruleVersion ?? null,
    ],
  );
  return result.rows[0].id as string;
}

/** Uses the just-saved original's resolved account/time; fees have no merchant or classification rule. */
export async function insertNotificationFee(
  client: DbClient,
  userId: string,
  transactionId: string,
  amountKrw: number,
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `insert into finance.transaction_history
     (user_id,kind,amount_krw,occurred_on,occurred_at,time_precision,time_source,source_time_zone,
      ledger_time_zone,account_id,account_resolution,memo)
     select user_id,'expense',$3,occurred_on,occurred_at,time_precision,time_source,source_time_zone,
      ledger_time_zone,account_id,account_resolution,'수수료'
     from finance.transaction_history where user_id=$1 and id=$2 and deleted_at is null returning id`,
    [userId, transactionId, amountKrw],
  );
  if (!result.rows[0]) throw unavailable();
  return result.rows[0].id;
}
