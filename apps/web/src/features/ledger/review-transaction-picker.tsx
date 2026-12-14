"use client";
import { useMemo, useState, type FormEvent } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { TransactionListQuerySchema, type Transaction, type TransactionListQuery, type Account, type NotificationProposal } from "@account-book/contracts";
import { useLedgerApi, useLedgerUser } from "./session.js";
import { resourceQuery } from "./query-options.js";
import { createTransactionsApi } from "./transactions/api.js";
import { transactionQuery } from "./transactions/query-options.js";
import { transactionTimeLabel } from "./transactions/transaction-time-label.js";
import { LedgerDialog } from "./dialog.js";
import { Feedback, Loading } from "./feedback.js";
import styles from "./ledger.module.css";

/** 실제로 저장된 날짜·시각 근거만 표시한다. 제안을 완성된 원장으로 오인하지 않게 한다. */
export function reviewEvidence(row: Transaction | NotificationProposal, accounts: Account[]) {
  const date = "occurredOn" in row ? row.occurredOn : row.time.occurredOn;
  const time = transactionTimeLabel({ time: row.time } as Transaction);
  const account = row.accountId === null ? "계좌 미지정" : accounts.find(a => a.id === row.accountId)?.name ?? "계좌 정보 확인 필요";
  return `${date} · ${time} · ${account}`;
}
export function ReviewTransactionPicker({ onSelect, onClose }: Readonly<{ onSelect(row: Transaction): void; onClose(): void }>) {
  const user = useLedgerUser(), core = useLedgerApi();
  const api = useMemo(() => createTransactionsApi(undefined, user), [user]);
  const [from, setFrom] = useState(""), [to, setTo] = useState(""), [filters, setFilters] = useState<TransactionListQuery>({}), [error, setError] = useState(false);
  const accounts = useQuery(resourceQuery(user, "accounts", true, core));
  const query = useInfiniteQuery(transactionQuery(user, filters, api));
  const rows = [...new Map((query.data?.pages.flatMap(p => p.items) ?? []).map(t => [t.id, t])).values()].filter(t => t.kind === "income" || t.kind === "expense");
  function search(event: FormEvent) {
    event.preventDefault();
    const result = TransactionListQuerySchema.safeParse({ ...(from ? { from } : {}), ...(to ? { to } : {}) });
    setError(!result.success); if (result.success) setFilters(result.data);
  }
  return <LedgerDialog title="기존 입출금 선택" onClose={onClose}>
    <form className={styles.form} aria-label="기존 거래 검색" onSubmit={search}>
      <label>시작일 (선택)<input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label>종료일 (선택)<input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
      <button className={styles.button}>검색</button>
    </form>
    {error && <Feedback error message="검색 날짜 범위를 확인해 주세요." />}
    {query.isPending || accounts.isPending ? <Loading /> : query.isError || accounts.isError ? <Feedback error message="기존 거래를 불러오지 못했어요. 닫은 뒤 다시 확인해 주세요." /> : <ul className={styles.managementList}>{rows.map(row => <li key={row.id}>
      <p>{row.counterpartyName ?? "상대 미확인"} · {row.amountKrw.toLocaleString("ko-KR")}원 · {row.kind === "income" ? "수입" : "지출"}</p>
      <p className={styles.hint}>{reviewEvidence(row, (accounts.data?.items ?? []) as Account[])}</p>
      <button type="button" className={styles.button} onClick={() => onSelect(row)}>이 거래 선택</button>
    </li>)}</ul>}
    {!query.isPending && !query.isError && !rows.length && <p>조회된 입출금이 없어요.</p>}
    <div className={styles.actions}>
      {query.hasNextPage && <button type="button" className={styles.button} disabled={query.isFetching} onClick={() => { void query.fetchNextPage(); }}>이전 거래 더 보기</button>}
      <button type="button" className={styles.button} onClick={onClose}>선택 취소</button>
    </div>
  </LedgerDialog>;
}
