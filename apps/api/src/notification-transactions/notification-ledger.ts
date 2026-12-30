import type { NotificationProposal } from "@account-book/contracts";
import type { DbClient } from "../core/user-database.js";
import { unavailable } from "../core/core-error.js";
import { resolveClassification } from "../classification-rules/classification-rules.repository.js";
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
