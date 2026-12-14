"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LedgerSummaryQuerySchema, type Account, type Category, type LedgerSummary, type LedgerSummaryQuery, type TransactionListQuery } from "@account-book/contracts";
import { ApiClientError } from "../../lib/http/api-client.js";
import { useLedgerApi, useLedgerUser } from "./session.js";
import { coreKeys, profileQuery, resourceQuery } from "./query-options.js";
import { TransactionFilters } from "./transactions/transaction-filters.js";
import { Feedback, Loading } from "./feedback.js";
import styles from "./ledger.module.css";
const columns = [
  ["incomeKrw", "원입금"], ["expenseKrw", "원출금"], ["netChangeKrw", "순변동"],
  ["netConsumptionKrw", "소비순액"],
  ["transferInKrw", "이체 입금 원금"], ["transferOutKrw", "이체 출금 원금"],
  ["expenseExcludingTransfersKrw", "이체 원금 제외 지출"],
  ["incomeExcludingTransfersAndReturnsKrw", "이체·환불 제외 수입"],
  ["linkedReturnKrw", "환불 입금 (보상 제외)"], ["compensationKrw", "추가 보상"],
] as const;
function Totals({ value }: Readonly<{ value: LedgerSummary["totals"] }>) {
  return <dl className={styles.summaryTotals}>{columns.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{value[key].toLocaleString("ko-KR")}원</dd></div>)}</dl>;
}
export function LedgerSummaryPage() {
  const api = useLedgerApi(), user = useLedgerUser(), client = useQueryClient();
  const [filters, setFilters] = useState<TransactionListQuery>({}), [groupBy, setGroupBy] = useState<NonNullable<LedgerSummaryQuery["groupBy"]>>("none");
  const accounts = useQuery(resourceQuery(user, "accounts", true, api)), categories = useQuery(resourceQuery(user, "categories", true, api)), profile = useQuery(profileQuery(user, api));
  const value = LedgerSummaryQuerySchema.parse({
    ...(filters.accountIds ? { accountIds: filters.accountIds } : {}), ...(filters.categoryIds ? { categoryIds: filters.categoryIds } : {}),
    ...(filters.from ? { from: filters.from } : {}), ...(filters.to ? { to: filters.to } : {}), groupBy,
  });
  const query = useQuery({ queryKey: [...coreKeys(user), "summary", value], queryFn: ({ signal }) => api.summary.get(value, signal), retry: false, gcTime: 0 });
  const loading = query.isPending || accounts.isPending || categories.isPending;
  const failed = query.isError || accounts.isError || categories.isError;
  function bucketName(key: string) {
    if (groupBy === "account") return accounts.data?.items.find(a => a.id === key)?.name ?? (key === "unassigned" ? "계좌 미지정" : key);
    if (groupBy === "category") return categories.data?.items.find(c => c.id === key)?.name ?? (key === "uncategorized" ? "미분류" : key);
    return key;
  }
  return <>
    <div className={styles.heading}><div><h1>입출금 통계</h1><p>선택 조건 전체를 서버에서 합산해요. 내려받은 거래 페이지의 합계가 아니며, 실제 은행 잔액을 뜻하지 않아요.</p></div></div>
    <section className={styles.panel} aria-label="입출금 통계 조회">
      <TransactionFilters accounts={(accounts.data?.items ?? []) as Account[]} categories={(categories.data?.items ?? []) as Category[]} summary {...(profile.data?.ledgerTimeZone ? { timeZone: profile.data.ledgerTimeZone } : {})} onApply={setFilters} />
      <div className={styles.toolbar}><h2>전체 조건 합계</h2><label>묶음 기준<select value={groupBy} onChange={e => setGroupBy(e.target.value as NonNullable<LedgerSummaryQuery["groupBy"]>)}><option value="none">총계만</option><option value="day">일별</option><option value="week">주별 (월~일)</option><option value="month">월별</option><option value="year">연도별</option><option value="account">계좌별</option><option value="category">카테고리별</option></select></label><button className={styles.button} disabled={query.isFetching || accounts.isFetching || categories.isFetching} onClick={() => { void client.invalidateQueries({ queryKey: coreKeys(user) }); }}>새로고침</button></div>
      {loading ? <Loading /> : failed ? <div className={styles.loading}>
        <Feedback error message={query.error instanceof ApiClientError && query.error.code === "LEDGER_VALIDATION_FAILED" ? "조회 조건 또는 묶음 수를 확인해 주세요. 366개를 넘는 묶음은 조회할 수 없어요. 기간을 좁히거나 총계만 조회해 주세요." : "통계를 불러오지 못했어요. 연결과 조회 조건을 확인하고 새로고침해 주세요."} />
        {groupBy !== "none" && <button className={styles.button} onClick={() => setGroupBy("none")}>같은 조건으로 총계만 조회</button>}
      </div> : query.data ? <>
        <p className={styles.progress}>선택 조건에 맞는 원장 {query.data.totals.count.toLocaleString("ko-KR")}건</p>
        <Totals value={query.data.totals} />
        {query.data.totals.uncertainTimeCount > 0 && <Feedback message={`시각 미상·추정 등 확인이 필요한 거래 ${query.data.totals.uncertainTimeCount}건이 포함돼요. 저장된 장부 날짜를 유지해 합산했어요.`} />}
        <p className={styles.summaryHint}>원입금·원출금은 실제 이동을 각각 한 번만 합산해요. 이체 원금과 환불은 해석용 구분이며 다시 더하지 않아요. 환불은 실제 입금 날짜에 남고 원지출 날짜를 바꾸지 않아요. 추가 보상은 환불 원금과 따로 구분하며 이체·환불 제외 수입에는 포함돼요.</p>
        <p className={styles.summaryHint}>소비순액은 원출금에서 이체 출금 원금과 연결된 환불을 뺀 금액이에요. 환불·보상을 구분하지 않은 배분은 환불로 계산하고, 명시한 보상은 소비순액에서 빼지 않아요. 환불만 있는 기간은 음수가 될 수 있어요.</p>
        {groupBy !== "none" && <div className={styles.tableScroll} role="region" aria-label="묶음별 통계" tabIndex={0}><table className={styles.table}><caption>각 묶음의 실제 이동과 연결 금액</caption><thead><tr><th scope="col">묶음</th><th scope="col">거래 수</th>{columns.map(([key, label]) => <th className={styles.number} scope="col" key={key}>{label}</th>)}</tr></thead><tbody>{query.data.buckets.map(bucket => <tr key={bucket.key}><th scope="row">{bucketName(bucket.key)}</th><td>{bucket.totals.count}</td>{columns.map(([key]) => <td className={styles.number} key={key}>{bucket.totals[key].toLocaleString("ko-KR")}원</td>)}</tr>)}</tbody></table>{!query.data.buckets.length && <p className={styles.empty}>조회 조건에 맞는 거래가 없어요.</p>}</div>}
      </> : null}
    </section>
  </>;
}
