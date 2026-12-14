import {
  LedgerSummaryQuerySchema,
  LedgerSummarySchema,
  type LedgerSummaryQuery,
  type LedgerSummary,
} from "@account-book/contracts";
import { CoreError } from "../core/core-error.js";
import { UserDatabase } from "../core/user-database.js";
import { input } from "../core/validation.js";
import { safeLedgerInteger } from "../accounts/opening-baselines.repository.js";

// 검증된 enum만 SQL 표현식으로 선택한다. query 문자열을 SQL에 보간하지 않는다.
const buckets = {
  none: "'all'",
  day: "t.occurred_on::text",
  week: "to_char(date_trunc('week',t.occurred_on),'YYYY-MM-DD')",
  month: "to_char(t.occurred_on,'YYYY-MM')",
  year: "to_char(t.occurred_on,'YYYY')",
  account: "coalesce(t.account_id::text,'unassigned')",
  category: "coalesce(t.category_id::text,'uncategorized')",
} as const;

/** 원장 한 행씩 집계한다. 환불 N:M JOIN으로 원거래 금액이 증폭되지 않게 별도 합계를 결합한다. */
export class LedgerSummaryRepository {
  constructor(private readonly database: UserDatabase) {}
  async get(userId: string, raw: LedgerSummaryQuery): Promise<LedgerSummary> {
    const value = input(LedgerSummaryQuerySchema, raw);
    return this.database.run(userId, async (client) => {
      const result = await client.query(
        `with filtered as (
    select t.*,${buckets[value.groupBy]} as bucket,
      coalesce((select l.principal_krw from finance.transfer_links l where l.user_id=$1 and l.deleted_at is null and l.unlinked_at is null and l.expense_transaction_id=t.id),case when t.kind='transfer_out' then t.amount_krw else 0 end) as transfer_out,
      coalesce((select l.principal_krw from finance.transfer_links l where l.user_id=$1 and l.deleted_at is null and l.unlinked_at is null and l.income_transaction_id=t.id),case when t.kind='transfer_in' then t.amount_krw else 0 end) as transfer_in,
      coalesce(r.returned,0) as returned,coalesce(r.compensated,0) as compensated
    from finance.transaction_history t
    left join lateral (select sum(a.amount_krw) filter(where a.component is distinct from 'compensation') as returned,
      sum(a.amount_krw) filter(where a.component='compensation') as compensated
      from finance.refund_allocations a join finance.purchase_groups g on g.user_id=a.user_id and g.id=a.purchase_group_id
      where a.user_id=$1 and a.income_transaction_id=t.id and g.deleted_at is null and g.unlinked_at is null) r on true
    where t.user_id=$1 and t.deleted_at is null and t.kind in ('income','expense','transfer_in','transfer_out')
      and ($2::date is null or t.occurred_on >= $2) and ($3::date is null or t.occurred_on <= $3)
      and ($4::uuid[] is null or t.account_id=any($4))
      and ($5::uuid[] is null or t.category_id=any($5) or exists(select 1 from finance.transaction_categories c where c.user_id=$1 and c.id=t.category_id and c.parent_id=any($5)))
   ) select bucket,grouping(bucket) as overall,count(*)::text as count,
     coalesce(sum(amount_krw) filter(where kind in ('income','transfer_in')),0)::text as income,
     coalesce(sum(amount_krw) filter(where kind in ('expense','transfer_out')),0)::text as expense,
     coalesce(sum(transfer_in),0)::text as transfer_in,coalesce(sum(transfer_out),0)::text as transfer_out,
     coalesce(sum(returned),0)::text as returned,coalesce(sum(compensated),0)::text as compensated,
     count(*) filter(where occurred_at is null or time_source='device_received')::text as uncertain
    from filtered group by grouping sets ((),(bucket)) order by overall desc,bucket limit 368`,
        [
          userId,
          value.from ?? null,
          value.to ?? null,
          value.accountIds ?? null,
          value.categoryIds ?? null,
        ],
      );
      // 합계는 전 범위에서 계산한다. 일별 결과가 너무 크면 잘라 보여주지 않고 기간/그룹 축소를 요청한다.
      if (value.groupBy !== "none" && result.rows.length > 367)
        throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
      const totals = (r: Record<string, string>) => {
        const income = BigInt(r.income!),
          expense = BigInt(r.expense!),
          incoming = BigInt(r.transfer_in!),
          outgoing = BigInt(r.transfer_out!),
          returned = BigInt(r.returned!);
        return {
          count: safeLedgerInteger(r.count!),
          incomeKrw: safeLedgerInteger(income),
          expenseKrw: safeLedgerInteger(expense),
          netChangeKrw: safeLedgerInteger(income - expense),
          transferInKrw: safeLedgerInteger(incoming),
          transferOutKrw: safeLedgerInteger(outgoing),
          linkedReturnKrw: safeLedgerInteger(returned),
          compensationKrw: safeLedgerInteger(r.compensated!),
          incomeExcludingTransfersAndReturnsKrw: safeLedgerInteger(
            income - incoming - returned,
          ),
          expenseExcludingTransfersKrw: safeLedgerInteger(expense - outgoing),
          netConsumptionKrw: safeLedgerInteger(expense - outgoing - returned),
          uncertainTimeCount: safeLedgerInteger(r.uncertain!),
        };
      };
      return LedgerSummarySchema.parse({
        groupBy: value.groupBy,
        totals: totals(result.rows[0]),
        buckets:
          value.groupBy === "none"
            ? []
            : result.rows
                .slice(1)
                .map((r) => ({ key: r.bucket, totals: totals(r) })),
      });
    });
  }
}
