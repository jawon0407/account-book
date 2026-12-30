import { createHash } from "node:crypto";
import type {
  NotificationIngestionInput,
  NotificationProposal,
} from "@account-book/contracts";
import type { DbClient } from "../core/user-database.js";
/** 동명이인/같은 금액은 고유 거래 ID가 아니다. 동일 출처의 반복 거래는 자동 제거하지 않는다. */
export function cashMatchKey(value: NotificationIngestionInput): Buffer | null {
  return value.counterpartyName === null
    ? null
    : createHash("sha256")
        .update(
          JSON.stringify([value.type, value.amountKrw, value.counterpartyName]),
        )
        .digest();
}
/** 끝자리 원문 대신 소유자 범위 비교값을 남긴다. 낮은 엔트로피이므로 암호화/익명화라고 주장하지 않는다. */
export function accountHintKeys(
  userId: string,
  suffix: string | null | undefined,
) {
  const hash = (hint: string) =>
    createHash("sha256")
      .update(userId + ":" + hint)
      .digest();
  return {
    hint3: suffix ? hash(suffix.slice(-3)) : null,
    hint4: suffix?.length === 4 ? hash(suffix) : null,
  };
}
type Match = {
  id: string;
  source_app: string;
  received_at: Date;
  run_id: string | null;
  elapsed_ms: string | null;
  evidence_at: Date | null;
  version: string;
  links: string;
  payment_instrument: NotificationIngestionInput["paymentInstrument"] | null;
};
/** 같은 활성 세션의 다른 출처만 검색한다. 새 이벤트의 출처가 이미 연결된 행은 재사용하지 않는다. */
export async function matchNotification(
  client: DbClient,
  userId: string,
  sid: string,
  value: NotificationIngestionInput,
  proposal: NotificationProposal,
  key: Buffer | null,
) {
  if (!key)
    return { possible: [] as string[], automatic: null as string | null };
  const hints = accountHintKeys(userId, value.accountSuffix);
  const rows = (
    await client.query<Match>(
      `select t.id,r.source_app,r.received_at,r.run_id,r.elapsed_ms,r.evidence_at,t.version,r.payment_instrument,
 (select count(*) from finance.notification_receipts x where x.user_id=r.user_id and x.transaction_id=t.id) as links
 from finance.notification_receipts r join finance.transaction_history t on t.user_id=r.user_id and t.id=r.transaction_id
 where r.user_id=$1 and r.collector_session=$2 and r.match_key=$3 and r.source_app<>$4 and t.deleted_at is null
 and not exists (
   select 1 from finance.notification_receipts x
   where x.user_id=r.user_id and x.transaction_id=t.id and x.source_app=$4
 )
 and ($10::text is null or nullif(r.payment_instrument,'unknown') is null or r.payment_instrument=$10)
 and ($5::uuid is null or r.account_id is null or r.account_id=$5)
 and ($8::bytea is null or r.hint3 is null or r.hint3=$8)
 and ($9::bytea is null or r.hint4 is null or r.hint4=$9)
 and case when $6::timestamptz is not null and r.evidence_at is not null then r.evidence_at=$6
 -- KB/Toss can reach the server in either order. Only the review window is symmetric.
 else r.received_at between $7::timestamptz-interval '24 hours' and $7::timestamptz+
   case when $10::text='kb-check-card' and r.payment_instrument=$10
     then interval '24 hours' else interval '5 seconds' end
 end
 order by r.received_at desc,r.event_id limit 21 for update of t`,
      [
        userId,
        sid,
        key,
        value.sourceApp,
        proposal.accountId,
        value.transactionTime?.occurredAt ?? null,
        value.receivedAt,
        hints.hint3,
        hints.hint4,
        value.paymentInstrument === "unknown"
          ? null
          : (value.paymentInstrument ?? null),
      ],
    )
  ).rows;
  const manual = await client.query<{ id: string }>(
    `select t.id from finance.transaction_history t where t.user_id=$1 and t.deleted_at is null
 and t.kind=$2 and t.amount_krw=$3 and t.counterparty_name=$4
 and ($5::uuid is null or t.account_id is null or t.account_id=$5)
 and not exists(select 1 from finance.notification_receipts r where r.user_id=t.user_id and r.transaction_id=t.id and r.match_key is not null)
 and case when $6::timestamptz is not null and t.occurred_at is not null then t.occurred_at=$6
 when t.occurred_at is not null then t.occurred_at between $7::timestamptz-interval '24 hours' and $7::timestamptz+interval '5 seconds'
 else t.occurred_on between $8::date-1 and $8::date end order by t.id limit 21 for update`,
    [
      userId,
      value.type,
      value.amountKrw,
      value.counterpartyName,
      proposal.accountId,
      value.transactionTime?.occurredAt ?? null,
      value.receivedAt,
      proposal.time.occurredOn,
    ],
  );
  const ids = [
    ...new Set([...rows.map((r) => r.id), ...manual.rows.map((r) => r.id)]),
  ].slice(0, 20);
  const pending = await client.query(
    "select 1 from finance.notification_receipts where user_id=$1 and collector_session=$2 and match_key=$3 and status='review' limit 1",
    [userId, sid, key],
  );
  const r = rows[0],
    arrival = value.arrival;
  let automatic: string | null = null;
  if (
    !manual.rowCount &&
    !pending.rowCount &&
    rows.length === 1 &&
    r &&
    value.paymentInstrument === "kb-check-card" &&
    r.payment_instrument === value.paymentInstrument &&
    arrival &&
    r.run_id === arrival.runId &&
    r.elapsed_ms !== null &&
    r.links === "1" &&
    r.version === "1"
  ) {
    const gap = arrival.elapsedMs - Number(r.elapsed_ms),
      wall = Date.parse(value.receivedAt) - r.received_at.getTime();
    // The only cross-source instrument supported by the contract is KB check card.
    const bankToss =
      (value.sourceApp === "viva.republica.toss" &&
        r.source_app === "com.kbstar.kbbank") ||
      (value.sourceApp === "com.kbstar.kbbank" &&
        r.source_app === "viva.republica.toss");
    if (
      bankToss &&
      Math.abs(gap) <= 5000 &&
      Math.abs(wall) <= 5000 &&
      Math.abs(gap - wall) <= 1000
    )
      automatic = r.id;
  }
  return { possible: ids, automatic };
}
