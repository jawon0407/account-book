import {
  buildTimedLedgerTime,
  LedgerIdSchema,
  OpeningBaselineSaveSchema,
  OpeningBaselineSchema,
  type OpeningBaselineSave,
  type OpeningBaseline,
} from "@account-book/contracts";
import { CoreError } from "../core/core-error.js";
import { input } from "../core/validation.js";
import { UserDatabase, type DbClient } from "../core/user-database.js";

/** SQL의 numeric 합계는 JS로 변환하기 전에 안전 정수 범위를 확인한다. */
export function safeLedgerInteger(value: string | number | bigint): number {
  const integer = BigInt(value);
  if (
    integer > BigInt(Number.MAX_SAFE_INTEGER) ||
    integer < BigInt(Number.MIN_SAFE_INTEGER)
  )
    throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
  return Number(integer);
}

/** 시작 잔액을 원장과 분리한다. 읽기는 실제 잔고 조회가 아닌 기록 기반 계산이다. */
export class OpeningBaselinesRepository {
  public constructor(private readonly database: UserDatabase) {}
  public async get(
    userId: string,
    accountId: string,
  ): Promise<OpeningBaseline> {
    const id = input(LedgerIdSchema, accountId);
    return this.database.run(userId, (client) => this.read(client, userId, id));
  }
  /** user→account 잠금과 expectedVersion으로 PC/모바일의 덮어쓰기를 막는다. */
  public async save(
    userId: string,
    accountId: string,
    raw: OpeningBaselineSave,
  ): Promise<OpeningBaseline> {
    const id = input(LedgerIdSchema, accountId),
      value = input(OpeningBaselineSaveSchema, raw);
    if (value.referenceAt && Date.parse(value.referenceAt) > Date.now())
      throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
    const date =
      value.referenceAt && value.timeZone
        ? buildTimedLedgerTime(
            {
              occurredAt: value.referenceAt,
              precision: "millisecond",
              source: "user",
              sourceTimeZone: value.timeZone,
            },
            value.timeZone,
          ).occurredOn
        : null;
    return this.database.run(userId, async (client) => {
      await client.query(
        'select user_id from "user".users where user_id=$1 for update',
        [userId],
      );
      const account = await client.query(
        "select archived_at from finance.accounts where user_id=$1 and id=$2 for update",
        [userId, id],
      );
      if (!account.rows[0]) throw new CoreError("LEDGER_NOT_FOUND", 404);
      if (account.rows[0].archived_at !== null)
        throw new CoreError("LEDGER_ACCOUNT_UNAVAILABLE", 409);
      // 이전 방식의 시작 잔액은 자동 삭제/변환하지 않는다. 이중 반영 대신 명시적 이관이 필요하다.
      const legacy = await client.query(
        "select 1 from finance.transaction_history where user_id=$1 and account_id=$2 and kind='opening_balance' and deleted_at is null limit 1",
        [userId, id],
      );
      if (legacy.rowCount) throw new CoreError("LEDGER_VERSION_CONFLICT", 409);
      const existing = await client.query(
        "select version from finance.account_opening_baselines where user_id=$1 and account_id=$2 for update",
        [userId, id],
      );
      if (Number(existing.rows[0]?.version ?? 0) !== value.expectedVersion)
        throw new CoreError("LEDGER_VERSION_CONFLICT", 409);
      if (existing.rowCount)
        await client.query(
          `update finance.account_opening_baselines set amount_krw=$3,reference_at=$4,reference_on=$5,time_zone=$6 where user_id=$1 and account_id=$2`,
          [
            userId,
            id,
            value.amountKrw,
            value.referenceAt,
            date,
            value.timeZone,
          ],
        );
      else
        await client.query(
          `insert into finance.account_opening_baselines(user_id,account_id,amount_krw,reference_at,reference_on,time_zone) values($1,$2,$3,$4,$5,$6)`,
          [
            userId,
            id,
            value.amountKrw,
            value.referenceAt,
            date,
            value.timeZone,
          ],
        );
      return this.read(client, userId, id);
    });
  }
  /** 기준 순간을 가로지르는 분/초 단위 기록과 같은 날 날짜-only 기록은 잔액을 확정하지 않는다. */
  private async read(
    client: DbClient,
    userId: string,
    id: string,
  ): Promise<OpeningBaseline> {
    const result = await client.query(
      `select a.id,b.version,b.amount_krw,b.reference_at,b.reference_on::text,b.time_zone,
   exists(select 1 from finance.transaction_history t where t.user_id=a.user_id and t.account_id=a.id and t.kind='opening_balance' and t.deleted_at is null) as legacy
   from finance.accounts a left join finance.account_opening_baselines b on b.user_id=a.user_id and b.account_id=a.id where a.user_id=$1 and a.id=$2`,
      [userId, id],
    );
    const row = result.rows[0];
    if (!row) throw new CoreError("LEDGER_NOT_FOUND", 404);
    const now = new Date().toISOString(),
      at = row.reference_at?.toISOString() ?? null;
    let change = 0,
      uncertain = 0,
      estimated = 0;
    if (at !== null) {
      const totals = await client.query(
        `with evidence as (
    select t.*,case time_precision when 'minute' then interval '1 minute' when 'second' then interval '1 second' else interval '0.001 second' end as span
    from finance.transaction_history t where user_id=$1 and account_id=$2 and deleted_at is null and kind in ('income','expense','transfer_in','transfer_out')
   ), classified as (
    select *,case
     when occurred_at is not null then
      case when occurred_at>$5::timestamptz then 'future'
       when occurred_at>$3::timestamptz then 'after'
       when occurred_at+span>$3::timestamptz and time_precision<>'millisecond' then 'uncertain' else 'before' end
     when occurred_on>($5::timestamptz at time zone $6)::date then 'future'
     when occurred_on=$4::date then 'uncertain'
     when ledger_time_zone is not null and ledger_time_zone<>$6 then 'uncertain'
     when occurred_on>$4::date then 'after' else 'before' end as position from evidence
   ) select coalesce(sum(case when kind in ('income','transfer_in') then amount_krw else -amount_krw end) filter(where position='after'),0)::text as delta,
    count(*) filter(where position='uncertain')::text as uncertain,
    count(*) filter(where position='after' and (occurred_at is null or time_source='device_received'))::text as estimated from classified`,
        [userId, id, at, row.reference_on, now, row.time_zone],
      );
      change = safeLedgerInteger(totals.rows[0].delta);
      uncertain = safeLedgerInteger(totals.rows[0].uncertain);
      estimated = safeLedgerInteger(totals.rows[0].estimated);
    }
    const amount =
      row.amount_krw === null || row.amount_krw === undefined
        ? null
        : safeLedgerInteger(row.amount_krw);
    return OpeningBaselineSchema.parse({
      accountId: id,
      version: Number(row.version ?? 0),
      amountKrw: amount,
      referenceAt: at,
      referenceOn: row.reference_on ?? null,
      timeZone: row.time_zone ?? null,
      calculatedAt: now,
      recordedNetChangeKrw: change,
      recordedBalanceKrw:
        amount === null || uncertain > 0
          ? null
          : safeLedgerInteger(BigInt(amount) + BigInt(change)),
      uncertainTransactionCount: uncertain,
      estimatedTransactionCount: estimated,
      legacyOpeningBalance: row.legacy,
    });
  }
}
