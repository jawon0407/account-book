"use client";
import { useState, type FormEvent } from "react";
import type { Account, Category, TransactionListQuery } from "@account-book/contracts";
import { Feedback } from "../feedback.js";
import { filterQuery, ledgerToday, type FilterDraft, type PeriodMode } from "./filter-model.js";
import styles from "../ledger.module.css";
export const transactionLabels = { income: "수입", expense: "지출", transfer_in: "이체 입금", transfer_out: "이체 출금", opening_balance: "시작 잔액" };
const empty: FilterDraft = { accountIds: [], categoryIds: [], mode: "all", anchor: "", from: "", to: "", type: "", review: "" };
export function TransactionFilters({ accounts, categories, timeZone, summary = false, onApply }: Readonly<{
  accounts: Account[]; categories: Category[]; timeZone?: string; summary?: boolean; onApply(value: TransactionListQuery): void;
}>) {
  const [draft, setDraft] = useState<FilterDraft>(empty), [error, setError] = useState(false);
  const patch = (value: Partial<FilterDraft>) => { setDraft(current => ({ ...current, ...value })); setError(false); };
  function submit(event: FormEvent) {
    event.preventDefault();
    try { onApply(filterQuery(draft)); setError(false); } catch { setError(true); }
  }
  function toggle(key: "accountIds" | "categoryIds", id: string) {
    patch({ [key]: draft[key].includes(id) ? draft[key].filter(value => value !== id) : [...draft[key], id] });
  }
  return <form className={styles.filters} aria-label="거래 필터" onSubmit={submit}>
    <p className={styles.filterHint}>계좌·카테고리는 각각 최대 30개까지 복수 선택해요. 대분류에는 소분류 거래가 포함돼요. 선택 해제는 전체예요.</p>
    <fieldset className={styles.multiChoice}><legend>계좌 필터</legend>{accounts.map(row => <label key={row.id}><input type="checkbox" checked={draft.accountIds.includes(row.id)} disabled={!draft.accountIds.includes(row.id) && draft.accountIds.length >= 30} onChange={() => toggle("accountIds", row.id)} />{row.name}{row.archivedAt ? " (보관)" : ""}</label>)}{!accounts.length && <p>등록된 계좌가 없어요.</p>}</fieldset>
    <fieldset className={styles.multiChoice}><legend>카테고리 필터</legend>{categories.map(row => <label key={row.id}><input type="checkbox" checked={draft.categoryIds.includes(row.id)} disabled={!draft.categoryIds.includes(row.id) && draft.categoryIds.length >= 30} onChange={() => toggle("categoryIds", row.id)} />{row.parentId ? `${categories.find(p => p.id === row.parentId)?.name ?? "대분류"} / ` : ""}{row.name}{row.archivedAt ? " (보관)" : ""}</label>)}{!categories.length && <p>등록된 카테고리가 없어요.</p>}</fieldset>
    <label>기간<select value={draft.mode} onChange={e => patch({ mode: e.target.value as PeriodMode, anchor: draft.anchor || (timeZone ? ledgerToday(timeZone) : "") })}>
      <option value="all">전체 기간</option><option value="day">1일</option><option value="week">1주 (월~일)</option><option value="month">1개월</option><option value="year">1년</option><option value="range">직접 기간 지정</option>
    </select></label>
    {draft.mode === "range" ? <><label>시작일<input type="date" value={draft.from} onChange={e => patch({ from: e.target.value })} /></label><label>종료일 (포함)<input type="date" value={draft.to} onChange={e => patch({ to: e.target.value })} /></label></> : draft.mode !== "all" ? <label>기준 날짜<input type="date" value={draft.anchor} onChange={e => patch({ anchor: e.target.value })} /></label> : null}
    {!summary && <><label>종류 필터<select value={draft.type} onChange={e => patch({ type: e.target.value as FilterDraft["type"] })}><option value="">모든 종류</option>{Object.entries(transactionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label>확인 사유<select value={draft.review} onChange={e => patch({ review: e.target.value as FilterDraft["review"] })}><option value="">모든 거래</option><option value="unassigned_account">계좌 미지정</option><option value="uncategorized">미분류</option><option value="time_review">시각 확인 필요</option></select></label></>}
    <div className={styles.actions}><button className={styles.primary}>조회하기</button><button className={styles.button} type="button" onClick={() => { setDraft(empty); setError(false); onApply({}); }}>필터 초기화</button></div>
    {error && <Feedback error message="날짜와 선택 항목을 확인해 주세요. 시작일은 종료일보다 늦을 수 없어요." />}
  </form>;
}
