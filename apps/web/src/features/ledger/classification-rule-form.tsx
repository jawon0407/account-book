"use client";
import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { ClassificationRuleSaveSchema, type Account, type Category, type ClassificationRuleSave, type Transaction } from "@account-book/contracts";
import { useLedgerApi } from "./session.js";
import { Feedback } from "./feedback.js";
import { useTransactionChange } from "./transactions/use-transaction-change.js";
import { ReviewTransactionPicker } from "./review-transaction-picker.js";
import styles from "./ledger.module.css";
export function ClassificationRuleForm({ initial, accounts, categories, onSave, onSaved, onClose, onPending }: Readonly<{
  initial: ClassificationRuleSave; accounts: Account[]; categories: Category[];
  onSave(value: ClassificationRuleSave): Promise<unknown>; onSaved(): void; onClose(): void; onPending(value: boolean): void;
}>) {
  const api = useLedgerApi(), [draft, setDraft] = useState(initial), [error, setError] = useState(""), [picking, setPicking] = useState(false);
  const [preview, setPreview] = useState<{ signature: string; text: string } | null>(null);
  const change = useTransactionChange(onSaved, onPending);
  const calculate = useMutation({ mutationFn: ({ rule, id }: { rule: ClassificationRuleSave; id: string }) => api.classificationRules.preview(rule, id), retry: false });
  const locked = change.pending || change.blocked || calculate.isPending;
  const patch = (value: Partial<ClassificationRuleSave>) => { setDraft(current => ({ ...current, ...value })); setError(""); };
  function submit(event: FormEvent) {
    event.preventDefault(); if (locked) return;
    const parsed = ClassificationRuleSaveSchema.safeParse(draft);
    if (!parsed.success) { setError("규칙 이름·상대명·분류와 금액·시간 범위를 확인해 주세요."); return; }
    void change.run(() => onSave(parsed.data));
  }
  async function showPreview(row: Transaction) {
    setPicking(false);
    const parsed = ClassificationRuleSaveSchema.safeParse({ ...draft, enabled: true });
    if (!parsed.success) { setError("미리보기 전에 규칙의 입력 조건을 확인해 주세요."); return; }
    const signature = JSON.stringify(draft); onPending(true);
    try {
      const result = await calculate.mutateAsync({ rule: parsed.data, id: row.id });
      const outcome = result.outcome === "matched" ? `‘${categories.find(c => c.id === result.categoryId)?.name ?? "선택 분류"}’로 분류` : result.outcome === "conflict" ? "다른 규칙과 충돌하여 미분류" : result.outcome === "inactive_category" ? "보관/미확인 분류여서 적용 안 함" : "조건에 맞지 않아 미분류";
      setPreview({ signature, text: `사용으로 켠 경우: ${outcome}. 선택한 거래는 변경하지 않았어요.` }); setError("");
    } catch { setError("미리보기를 계산하지 못했어요. 입력 조건과 거래를 확인해 주세요."); }
    finally { onPending(false); }
  }
  return <>
    <form className={styles.form} aria-label="자동분류 규칙 편집" onSubmit={submit}>
      <fieldset disabled={locked}>
        <label>규칙 이름<input value={draft.name} maxLength={50} onChange={e => patch({ name: e.target.value })} /></label>
        <label>입출금 방향<select value={draft.kind} onChange={e => patch({ kind: e.target.value as "income" | "expense", categoryId: "" })}><option value="expense">지출</option><option value="income">수입</option></select></label>
        <label>정확한 거래 상대명 / 별칭 (한 줄에 하나)<textarea value={draft.counterparties.join("\n")} rows={3} onChange={e => patch({ counterparties: e.target.value.split("\n") })} /></label>
        <p className={styles.hint}>최대 10개. 부분 일치나 이름 추측 없이 정확히 일치하는 표기만 사용해요.</p>
        <label>지정할 카테고리<select value={draft.categoryId} onChange={e => patch({ categoryId: e.target.value })}><option value="">선택해 주세요</option>{categories.filter(c => c.kind === draft.kind && (c.archivedAt === null || c.id === draft.categoryId)).map(c => <option key={c.id} value={c.id}>{c.parentId ? `${categories.find(p => p.id === c.parentId)?.name ?? "대분류"} / ` : ""}{c.name}{c.archivedAt ? " (보관)" : ""}</option>)}</select></label>
        <label>계좌 조건 (선택)<select value={draft.accountId ?? ""} onChange={e => patch({ accountId: e.target.value || null })}><option value="">모든 계좌·미지정 포함</option>{accounts.filter(a => a.archivedAt === null || a.id === draft.accountId).map(a => <option key={a.id} value={a.id}>{a.name}{a.archivedAt ? " (보관)" : ""}</option>)}</select></label>
        <label>출처 앱 패키지 (선택)<input value={draft.sourceApp ?? ""} maxLength={150} onChange={e => patch({ sourceApp: e.target.value || null })} /></label>
        <label>최소 금액 (원, 포함)<input inputMode="numeric" value={draft.minAmount ?? ""} onChange={e => { if (/^\d*$/.test(e.target.value)) patch({ minAmount: e.target.value ? Number(e.target.value) : null }); }} /></label>
        <label>최대 금액 (원, 포함)<input inputMode="numeric" value={draft.maxAmount ?? ""} onChange={e => { if (/^\d*$/.test(e.target.value)) patch({ maxAmount: e.target.value ? Number(e.target.value) : null }); }} /></label>
        <fieldset className={styles.weekdays}><legend>요일 (선택 없음 = 매일)</legend>{["일", "월", "화", "수", "목", "금", "토"].map((name, day) => <label className={styles.checkboxLabel} key={day}><input type="checkbox" checked={draft.weekdays.includes(day)} onChange={() => patch({ weekdays: draft.weekdays.includes(day) ? draft.weekdays.filter(v => v !== day) : [...draft.weekdays, day] })} />{name}</label>)}</fieldset>
        <label>시작 시간 (포함)<input type="time" value={draft.startTime ?? ""} onChange={e => patch({ startTime: e.target.value || null })} /></label>
        <label>종료 시간 (미포함)<input type="time" value={draft.endTime ?? ""} onChange={e => patch({ endTime: e.target.value || null })} /></label>
        <p className={styles.hint}>시간은 양쪽을 함께 입력해요. 자정을 넘기면 시작한 날의 요일 기준이며, 거래에 저장된 장부 시간대를 사용해요. 추정 시각에는 요일·시간 조건을 적용하지 않아요.</p>
        <label className={styles.checkboxLabel}><input type="checkbox" checked={draft.enabled} onChange={e => patch({ enabled: e.target.checked })} />앞으로 들어오는 거래에 사용</label>
      </fieldset>
      {(error || change.message) && <Feedback error message={error || change.message} />}
      {preview?.signature === JSON.stringify(draft) && <Feedback message={preview.text} />}
      <div className={styles.actions}>
        <button type="button" className={styles.button} disabled={change.pending || calculate.isPending} onClick={onClose}>{change.blocked ? "닫고 목록 확인" : "취소"}</button>
        <button type="button" className={styles.button} disabled={locked} onClick={() => setPicking(true)}>켜짐 가정 미리보기</button>
        <button className={styles.primary} disabled={locked}>{change.pending ? "저장 중…" : "규칙 저장"}</button>
      </div>
    </form>
    {picking && <ReviewTransactionPicker onClose={() => setPicking(false)} onSelect={row => { void showPreview(row); }} />}
  </>;
}
