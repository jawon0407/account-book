"use client";
import { useState, type FormEvent } from "react";
import { resolveLocalClock, UpdateTransactionInputSchema, type Account, type Category, type Transaction, type UpdateTransactionInput } from "@account-book/contracts";
import { Feedback } from "../feedback.js";
import { useTransactionChange } from "./use-transaction-change.js";
import { transactionTimeLabel } from "./transaction-time-label.js";
import { TransactionTimeEditor, type ClockDraft } from "./transaction-time-editor.js";
import styles from "../ledger.module.css";
type Props = Readonly<{ row: Transaction; accounts: Account[]; categories: Category[]; onSave(value: UpdateTransactionInput): Promise<unknown>; onSaved(): void; onClose(): void; onPending?(value: boolean): void }>;

/** @param props 편집을 시작할 때의 거래 snapshot과 참조 목록. 원본 버전은 저장/재조회 전까지 바꾸지 않는다. */
export function TransactionEditForm({ row, accounts, categories, onSave, onSaved, onClose, onPending }: Props) {
  const [type, setType] = useState<"income" | "expense">(row.kind === "income" ? "income" : "expense");
  const [accountId, setAccount] = useState(row.accountId ?? ""), [categoryId, setCategory] = useState(row.categoryId ?? "");
  const [counterpartyName, setCounterpartyName] = useState(row.counterpartyName ?? "");
  const [clearTime, setClearTime] = useState(false), hasTime = row.time?.occurredAt != null;
  const [correctTime, setCorrectTime] = useState(false);
  const [clockDraft, setClockDraft] = useState<ClockDraft>({ date: "", clock: "", zone: row.time?.sourceTimeZone ?? "" });
  const [amount, setAmount] = useState(String(row.amountKrw)), [date, setDate] = useState(row.occurredOn), [memo, setMemo] = useState(row.memo ?? ""), [validation, setValidation] = useState("");
  const change = useTransactionChange(onSaved, onPending);
  const availableAccounts = accounts.filter(item => !item.archivedAt || item.id === row.accountId);
  const availableCategories = categories.filter(item => item.kind === type && (!item.archivedAt || (item.id === row.categoryId && type === row.kind)));
  const editable = row.kind === "income" || row.kind === "expense";
  /** @param event 제출 이벤트. 빈 관계·상대명·메모는 null로 해제하고 원본 버전으로 경쟁 수정을 검사한다. */
  function submit(event: FormEvent) {
    event.preventDefault(); if (!editable || change.pending || change.blocked) return;
    let timePatch: Partial<UpdateTransactionInput> = { occurredOn: date, ...(hasTime && clearTime ? { time: null } : {}) };
    if (correctTime) {
      try { timePatch = { time: resolveLocalClock(clockDraft.date, clockDraft.clock, clockDraft.zone) }; }
      catch { setValidation("날짜·시각·시간대를 확인해 주세요. 존재하지 않거나 두 번 겹치는 시각은 자동으로 선택하지 않아요. 시각이 불확실하면 날짜만 지정해 주세요."); return; }
    }
    const parsed = UpdateTransactionInputSchema.safeParse({ expectedVersion: row.version, type, accountId: accountId || null, categoryId: categoryId || null, counterpartyName: counterpartyName.trim() ? counterpartyName : null, amountKrw: /^\d+$/u.test(amount) ? Number(amount) : NaN, ...timePatch, memo: memo.trim() ? memo : null });
    if (!parsed.success) { setValidation("날짜와 1원 이상의 정수 금액을 확인해 주세요. 거래 상대명은 200자, 메모는 500자까지 입력할 수 있어요."); return; }
    setValidation(""); void change.run(() => onSave(parsed.data));
  }
  if (!editable) return <Feedback error message="이체와 시작 잔액은 일반 거래로 수정할 수 없어요." />;
  return <form className={styles.form} aria-label="거래 수정" onSubmit={submit}>
    <fieldset disabled={change.pending || change.blocked}>
      <label htmlFor="edit-type">거래 종류</label><select id="edit-type" value={type} onChange={e => { const next = e.target.value as "income" | "expense"; setType(next); if (!categories.some(item => item.id === categoryId && item.kind === next)) setCategory(""); }}><option value="expense">지출</option><option value="income">수입</option></select>
      <label htmlFor="edit-account">계좌</label><select id="edit-account" value={accountId} onChange={e => setAccount(e.target.value)}><option value="">계좌 미지정</option>{accountId && !availableAccounts.some(item => item.id === accountId) && <option value={accountId}>계좌 정보 확인 필요</option>}{availableAccounts.map(item => <option key={item.id} value={item.id}>{item.name}{item.archivedAt ? " (보관됨)" : ""}</option>)}</select>
      <label htmlFor="edit-category">카테고리</label><select id="edit-category" value={categoryId} onChange={e => setCategory(e.target.value)}><option value="">미분류</option>{categoryId && !availableCategories.some(item => item.id === categoryId) && <option value={categoryId}>분류 정보 확인 필요</option>}{availableCategories.map(item => <option key={item.id} value={item.id}>{item.name}{item.archivedAt ? " (보관됨)" : ""}</option>)}</select>
      <label htmlFor="edit-counterparty">거래 상대명 (선택)</label><input id="edit-counterparty" maxLength={200} autoComplete="off" value={counterpartyName} onChange={e => setCounterpartyName(e.target.value)} />
      <label htmlFor="edit-amount">금액 (원)</label><input id="edit-amount" inputMode="numeric" autoComplete="off" value={amount} onChange={e => setAmount(e.target.value)} />
      <label htmlFor="edit-date">거래일</label><input id="edit-date" type="date" disabled={correctTime || (hasTime && !clearTime)} aria-describedby={hasTime ? "edit-time-hint" : undefined} value={date} onChange={e => setDate(e.target.value)} />
      {row.time?.source === "device_received" && <p className={styles.muted}>시각 확인 필요: 현재 알림 수신 시각으로 기록되어 있어요.</p>}
      <label className={styles.checkboxLabel}><input type="checkbox" checked={correctTime} onChange={e => { setCorrectTime(e.target.checked); setClearTime(false); setDate(row.occurredOn); }} /> 실제 거래 시각 정정</label>
      {correctTime && <TransactionTimeEditor value={clockDraft} onChange={setClockDraft} />}
      {hasTime && <><p id="edit-time-hint" className={styles.muted}>기록된 시각: {transactionTimeLabel(row)}. 날짜만 정정하려면 시각을 지워야 해요. 다른 항목만 수정하면 시각은 유지돼요.</p>
        <label className={styles.checkboxLabel}><input type="checkbox" checked={clearTime} onChange={e => { setClearTime(e.target.checked); setCorrectTime(false); if (!e.target.checked) setDate(row.occurredOn); }} /> 기록된 시각을 지우고 날짜만 지정</label></>}
      <label htmlFor="edit-memo">메모 (선택)</label><textarea id="edit-memo" rows={3} maxLength={500} autoComplete="off" value={memo} onChange={e => setMemo(e.target.value)} />
    </fieldset>
    {validation && <Feedback error message={validation} />}{change.message && <Feedback error message={change.message} />}
    <div className={styles.actions}><button type="button" className={styles.button} disabled={change.pending} onClick={onClose}>{change.blocked ? "닫고 목록 확인" : "취소"}</button><button className={styles.primary} disabled={change.pending || change.blocked}>{change.pending ? "저장 중…" : "저장하기"}</button></div>
  </form>;
}
