"use client";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { Account, OpeningBaseline, OpeningBaselineSave } from "@account-book/contracts";
import { useLedgerApi, useLedgerUser } from "./session.js";
import { coreKeys, profileQuery } from "./query-options.js";
import { LedgerDialog } from "./dialog.js";
import { Feedback, Loading } from "./feedback.js";
import { useTransactionChange } from "./transactions/use-transaction-change.js";
import { openingBalanceInput, type OpeningBalanceDraft } from "./opening-balance-model.js";
import styles from "./ledger.module.css";
const money = (value: number) => `${value.toLocaleString("ko-KR")}원`;
export function OpeningBalanceForm({ initial, account, defaultTimeZone, onSave, onSaved, onClose, onPending }: Readonly<{
  initial: OpeningBaseline; account: Account; defaultTimeZone: string; onSave(value: OpeningBaselineSave): Promise<unknown>;
  onSaved(): void; onClose(): void; onPending(value: boolean): void;
}>) {
  const [snapshot] = useState(initial);
  const [draft, setDraft] = useState<OpeningBalanceDraft>({ enabled: initial.amountKrw !== null, amount: initial.amountKrw === null ? "" : String(initial.amountKrw), changeReference: initial.referenceAt === null, date: initial.referenceOn ?? "", clock: "", timeZone: initial.timeZone ?? defaultTimeZone });
  const [error, setError] = useState("");
  const change = useTransactionChange(onSaved, onPending), readOnly = account.archivedAt !== null || snapshot.legacyOpeningBalance;
  const locked = change.pending || change.blocked || readOnly;
  const patch = (value: Partial<OpeningBalanceDraft>) => { setDraft(current => ({ ...current, ...value })); setError(""); };
  function submit(event: FormEvent) {
    event.preventDefault(); if (locked) return;
    try { const value = openingBalanceInput(snapshot, draft); setError(""); void change.run(() => onSave(value)); }
    catch { setError("정수 금액·기준 날짜/시각·IANA 시간대를 확인해 주세요. 미래 시점이나 DST로 없거나 중복된 시각은 사용할 수 없어요."); }
  }
  return <>
    <dl className={styles.details}>
      <dt>시작 잔액</dt><dd>{snapshot.amountKrw === null ? "미설정" : money(snapshot.amountKrw)}</dd>
      <dt>장부상 잔액</dt><dd>{snapshot.amountKrw === null ? "미설정" : snapshot.recordedBalanceKrw === null ? "계산 보류 · 거래 시각 확인 필요" : money(snapshot.recordedBalanceKrw)}</dd>
      <dt>기준 이후 기록 순변동</dt><dd>{snapshot.amountKrw === null ? "기준 미설정" : money(snapshot.recordedNetChangeKrw)}</dd>
      <dt>계산 시각 (UTC)</dt><dd>{snapshot.calculatedAt}</dd>
    </dl>
    <p className={styles.hint}>은행의 실제 잔액이 아니에요. 시작 잔액은 새 수입으로 기록하지 않고 기준 시점 이후 기록을 계산해요. 미설정은 0원과 달라요.</p>
    {snapshot.uncertainTransactionCount > 0 && <Feedback message={`기준 시점 포함 여부를 확정하지 못한 거래 ${snapshot.uncertainTransactionCount}건이 있어요. 장부상 잔액을 확정값으로 사용하지 말고 거래 시각을 확인해 주세요.`} />}
    {snapshot.estimatedTransactionCount > 0 && <Feedback message={`수신 시각으로 추정한 거래 ${snapshot.estimatedTransactionCount}건이 포함돼요.`} />}
    {snapshot.legacyOpeningBalance && <Feedback error message="기존 시작 잔액 거래가 있어 중복 적용을 막기 위해 새 기준값을 설정할 수 없어요. 기존 기록을 먼저 확인해 주세요." />}
    {account.archivedAt && <p className={styles.hint}>보관 계좌는 조회만 할 수 있어요.</p>}
    <form className={styles.form} aria-label="시작 잔액 편집" onSubmit={submit}>
      <fieldset disabled={locked}>
        <label className={styles.checkboxLabel}><input type="checkbox" checked={draft.enabled} onChange={e => patch({ enabled: e.target.checked })} />시작 잔액 설정</label>
        {draft.enabled ? <>
          <label>시작 잔액 금액 (원)<input inputMode="text" value={draft.amount} onChange={e => patch({ amount: e.target.value })} /></label>
          <p className={styles.hint}>음수·0원도 설정할 수 있어요.</p>
          {snapshot.referenceAt !== null && <><p className={styles.hint}>저장된 기준: {snapshot.referenceAt} (UTC) · {snapshot.timeZone}. 시각 변경을 선택하지 않으면 이 순간을 그대로 유지해요.</p><label className={styles.checkboxLabel}><input type="checkbox" checked={draft.changeReference} onChange={e => patch({ changeReference: e.target.checked })} />기준 날짜와 시각 변경</label></>}
          {(draft.changeReference || snapshot.referenceAt === null) && <>
            <label>기준 날짜<input type="date" value={draft.date} onChange={e => patch({ date: e.target.value })} /></label>
            <label>기준 시각<input type="time" value={draft.clock} onChange={e => patch({ clock: e.target.value })} /></label>
            <label>기준 시간대 (IANA)<input value={draft.timeZone} placeholder="Asia/Seoul" maxLength={100} onChange={e => patch({ timeZone: e.target.value })} /></label>
          </>}
        </> : <p className={styles.hint}>저장하면 시작 잔액 설정만 해제해요. 기존 입출금 거래는 삭제하지 않아요.</p>}
      </fieldset>
      {(error || change.message) && <Feedback error message={error || change.message} />}
      <div className={styles.actions}><button type="button" className={styles.button} disabled={change.pending} onClick={onClose}>{change.blocked ? "닫고 목록 확인" : "닫기"}</button>{!readOnly && <button className={styles.primary} disabled={locked}>{change.pending ? "저장 중…" : "시작 잔액 저장"}</button>}</div>
    </form>
  </>;
}
export function OpeningBalanceDialog({ account, onClose, onSaved }: Readonly<{ account: Account; onClose(): void; onSaved(): void }>) {
  const user = useLedgerUser(), api = useLedgerApi(), [pending, setPending] = useState(false);
  const query = useQuery({ queryKey: [...coreKeys(user), "opening-balance", account.id], queryFn: ({ signal }) => api.openingBalance.get(account.id, signal), retry: false, gcTime: 0 });
  const profile = useQuery(profileQuery(user, api));
  const mutation = useMutation({ mutationFn: (value: OpeningBaselineSave) => api.openingBalance.save(account.id, value), retry: false });
  const close = () => { if (!pending) onClose(); };
  return <LedgerDialog title={`${account.name} · 시작 잔액·장부상 잔액`} onClose={close}>
    {query.isPending || profile.isPending ? <Loading /> : query.isError || !query.data ? <><Feedback error message="잔액 기준값을 불러오지 못했어요. 닫은 뒤 다시 확인해 주세요." /><button className={styles.button} onClick={close}>닫기</button></> :
      <OpeningBalanceForm initial={query.data} account={account} defaultTimeZone={profile.data?.ledgerTimeZone ?? ""} onPending={setPending} onClose={close} onSaved={onSaved} onSave={value => mutation.mutateAsync(value)} />}
  </LedgerDialog>;
}
