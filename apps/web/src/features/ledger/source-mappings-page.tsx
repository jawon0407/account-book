"use client";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SourceMappingSaveSchema, notificationMappingRestriction, type SourceMappingSave, type Account } from "@account-book/contracts";
import { useLedgerApi, useLedgerUser } from "./session.js";
import { coreKeys, resourceQuery } from "./query-options.js";
import { Feedback, Loading } from "./feedback.js";
import { LedgerDialog } from "./dialog.js";
import { useTransactionChange } from "./transactions/use-transaction-change.js";
import styles from "./ledger.module.css";
export function SourceMappingForm({ initial, accounts, onSave, onSaved, onClose, onPending }: Readonly<{
  initial: SourceMappingSave; accounts: Account[]; onSave(value: SourceMappingSave): Promise<unknown>;
  onSaved(): void; onClose(): void; onPending(value: boolean): void;
}>) {
  const [draft, setDraft] = useState(initial), [error, setError] = useState("");
  const change = useTransactionChange(onSaved, onPending), locked = change.pending || change.blocked;
  const retired = initial.expectedVersion > 0 && !!notificationMappingRestriction(initial.sourceApp, initial.parserVersion);
  const patch = (value: Partial<SourceMappingSave>) => { setDraft(current => ({ ...current, ...value })); setError(""); };
  function submit(event: FormEvent) {
    event.preventDefault(); if (locked || (retired && (draft.enabled || !initial.enabled))) return;
    const parsed = SourceMappingSaveSchema.safeParse(draft);
    if (!parsed.success) { setError(notificationMappingRestriction(draft.sourceApp, draft.parserVersion) ? "카카오톡·문자 알림은 연결할 수 없어요." : "앱 패키지·판독 형식·끝 3~4자리·장부 계좌를 확인해 주세요."); return; }
    void change.run(() => onSave(parsed.data));
  }
  return <form className={styles.form} aria-label="알림과 계좌 연결 편집" onSubmit={submit}>
    {retired && <p className={styles.hint}>지원이 종료된 알림 연결이에요. 사용을 끌 수 있지만 다시 켤 수 없어요.</p>}
    <fieldset disabled={locked}>
      <label>알림을 보낸 앱 패키지<input disabled={retired} value={draft.sourceApp} maxLength={150} placeholder="com.kbstar.kbbank" onChange={e => {
        const sourceApp = e.target.value;
        patch({ sourceApp, ...(sourceApp !== "com.android.shell" && draft.parserVersion === "financial-message-v1" ? { parserVersion: "kb-v1" } : {}) });
      }} /></label>
      <label>알림 판독 형식<select disabled={retired} value={draft.parserVersion} onChange={e => patch({ parserVersion: e.target.value as SourceMappingSave["parserVersion"] })}>
        <option value="kb-v1">KB 입출금</option><option value="kakao-v1">카카오뱅크 입출금</option><option value="toss-v1">토스 입출금</option>
        {draft.sourceApp === "com.android.shell" ? <option value="financial-message-v1">합성 검수 전용 형식</option> : retired && draft.parserVersion === "financial-message-v1" ? <option value="financial-message-v1">기존 알림 형식</option> : null}
      </select></label>
      <label>알림에 표시된 계좌 끝 3~4자리 (선택)<input disabled={retired} inputMode="numeric" maxLength={4} value={draft.accountSuffix ?? ""} onChange={e => patch({ accountSuffix: e.target.value || null })} /></label>
      <p className={styles.hint}>전체 계좌번호는 입력하지 마세요. 비워두면 계좌 단서가 없는 알림에만 적용해요.</p>
      <label>가계부 계좌<select disabled={retired} value={draft.accountId} onChange={e => patch({ accountId: e.target.value })}><option value="">선택해 주세요</option>{accounts.filter(a => a.archivedAt === null || a.id === draft.accountId).map(a => <option key={a.id} value={a.id}>{a.name}{a.archivedAt ? " (보관)" : ""}</option>)}</select></label>
      <label className={styles.checkboxLabel}><input type="checkbox" disabled={retired && !draft.enabled} checked={draft.enabled} onChange={e => patch({ enabled: e.target.checked })} />이 연결 사용</label>
    </fieldset>
    {(error || change.message) && <Feedback error message={error || change.message} />}
    <div className={styles.actions}><button type="button" className={styles.button} disabled={change.pending} onClick={onClose}>{change.blocked ? "닫고 목록 확인" : "취소"}</button><button className={styles.primary} disabled={locked || (retired && (draft.enabled || !initial.enabled))}>{change.pending ? "저장 중…" : "연결 저장"}</button></div>
  </form>;
}
export function SourceMappingsPage() {
  const api = useLedgerApi(), user = useLedgerUser(), client = useQueryClient();
  const [draft, setDraft] = useState<SourceMappingSave | null>(null), [pending, setPending] = useState(false), [message, setMessage] = useState("");
  const mappings = useQuery({ queryKey: [...coreKeys(user), "source-mappings"], queryFn: ({ signal }) => api.sourceMappings.list(signal), retry: false, gcTime: 0 });
  const accounts = useQuery(resourceQuery(user, "accounts", true, api));
  const save = useMutation({ mutationFn: (value: SourceMappingSave) => api.sourceMappings.save(value), retry: false });
  const loading = mappings.isPending || accounts.isPending, failed = mappings.isError || accounts.isError;
  function refresh() { void client.invalidateQueries({ queryKey: coreKeys(user) }); }
  function close() { if (!pending) { setDraft(null); refresh(); } }
  return <>
    <div className={styles.heading}><div><h1>알림과 계좌 연결</h1><p>실제 은행 연결이 아니에요. 출처·판독 형식·끝자리가 맞을 때 앞으로 들어오는 거래의 장부 계좌를 지정해요. 여러 계좌가 맞으면 미지정으로 남겨요.</p></div></div>
    {message && <Feedback message={message} />}
    <section className={styles.panel} aria-label="출처 연결 목록">
      <div className={styles.toolbar}><h2>내 연결</h2><button className={styles.button} disabled={loading || !!draft} onClick={refresh}>목록 새로고침</button><button className={styles.primary} disabled={loading || failed || !!draft || (mappings.data?.items.length ?? 0) >= 1000} onClick={() => { setMessage(""); setDraft({ id: crypto.randomUUID(), expectedVersion: 0, sourceApp: "", parserVersion: "kb-v1", accountSuffix: null, accountId: "", enabled: false }); }}>새 연결 만들기</button></div>
      {loading ? <Loading /> : failed ? <Feedback error message="연결과 계좌 목록을 불러오지 못했어요. 새로고침해 주세요." /> : <ul className={styles.managementList}>{mappings.data?.items.map(row => <li key={row.id}>
        <h3>{row.sourceApp} · {row.accountSuffix ?? "계좌 단서 없음"}</h3><p>{accounts.data?.items.find(a => a.id === row.accountId)?.name ?? "계좌 확인 필요"} · {row.parserVersion} · {row.enabled ? "사용" : "사용 안 함"}</p>
        <button className={styles.button} onClick={() => { const { version, updatedAt: _at, ...fields } = row; void _at; setMessage(""); setDraft({ ...fields, expectedVersion: version }); }}>연결 수정</button>
      </li>)}</ul>}
      {!loading && !failed && !mappings.data?.items.length && <p className={styles.empty}>저장한 연결이 없어요. 새 연결은 기본 꺼짐이에요.</p>}
    </section>
    {draft && <LedgerDialog title="알림과 계좌 연결 편집" onClose={close}><SourceMappingForm initial={draft} accounts={(accounts.data?.items ?? []) as Account[]} onSave={value => save.mutateAsync(value)} onPending={setPending} onClose={close} onSaved={() => { setDraft(null); setMessage("연결을 저장했어요. 과거 거래는 변경하지 않았어요."); refresh(); }} /></LedgerDialog>}
  </>;
}
