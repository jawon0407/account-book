"use client";
import { useEffect, useRef, useState } from "react";
import type { Account, DeleteTransactionBundleInput, Transaction, TransactionListQuery, TransactionListResponse, TransactionTrashPreview } from "@account-book/contracts";
import { Feedback, errorMessage } from "../feedback.js";
import { useTransactionChange } from "./use-transaction-change.js";
import styles from "../ledger.module.css";
type Props = Readonly<{
  row: Transaction; snapshots: Transaction[]; accounts: Account[];
  onPreview(transactionId: string): Promise<TransactionTrashPreview>;
  onReadPage(query: TransactionListQuery, signal: AbortSignal): Promise<TransactionListResponse>;
  onDelete(value: DeleteTransactionBundleInput): Promise<unknown>;
  onDeleted(): void; onClose(): void; onPending?(value: boolean): void;
}>;

/** Match every displayed snapshot to the acknowledged server scope; never silently adopt a newer version. */
export function trashPreviewRows(preview: TransactionTrashPreview, snapshots: Transaction[]) {
  const versions = new Map(preview.transactions.map(item => [item.id, item.expectedVersion]));
  const rows = new Map<string, Transaction>();
  let conflict = false;
  for (const row of snapshots) {
    const expected = versions.get(row.id);
    if (expected === undefined) continue;
    if (row.version !== expected || row.deletedAt !== null || !["income", "expense"].includes(row.kind)) conflict = true;
    else rows.set(row.id, row);
  }
  return { rows: preview.transactions.flatMap(item => rows.has(item.id) ? [rows.get(item.id)!] : []), conflict };
}

/** One server preview, exact snapshots and explicit acknowledgement precede every bundle deletion. */
export function TransactionDeleteForm({ row, snapshots, accounts, onPreview, onReadPage, onDelete, onDeleted, onClose, onPending }: Props) {
  const [initial] = useState(() => ({ row, snapshots, onPreview, onReadPage }));
  const [preview, setPreview] = useState<TransactionTrashPreview | null>(null), [rows, setRows] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true), [readError, setReadError] = useState("");
  const [scopeConflict, setScopeConflict] = useState(false), [acknowledged, setAcknowledged] = useState(false);
  const [cursor, setCursor] = useState<string | undefined>(), [exhausted, setExhausted] = useState(false);
  const alive = useRef(true), reading = useRef(false), seenCursors = useRef(new Set<string>()), abort = useRef<AbortController | null>(null);
  const change = useTransactionChange(onDeleted, onPending);
  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    void initial.onPreview(initial.row.id).then(value => {
      if (cancelled) return;
      if (value.transactionId !== initial.row.id) { setScopeConflict(true); return; }
      const matched = trashPreviewRows(value, [initial.row, ...initial.snapshots]);
      setPreview(value); setRows(matched.rows); setScopeConflict(matched.conflict);
    }).catch(error => { if (!cancelled) setReadError(errorMessage(error)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; alive.current = false; abort.current?.abort(); };
  }, [initial]);

  const complete = preview !== null && !scopeConflict && rows.length === preview.transactions.length;
  /** User-requested single pages only. Retain needed rows, not a second whole-ledger cache. */
  async function readNextPage() {
    if (!preview || complete || exhausted || scopeConflict || reading.current || change.pending || change.blocked) return;
    reading.current = true; setLoading(true); setReadError("");
    const controller = new AbortController(); abort.current = controller;
    try {
      const page = await initial.onReadPage({ limit: 100, ...(cursor ? { cursor } : {}) }, controller.signal);
      if (!alive.current) return;
      const matched = trashPreviewRows(preview, [...rows, ...page.items]);
      const repeated = page.nextCursor !== null && seenCursors.current.has(page.nextCursor);
      setRows(matched.rows); setScopeConflict(matched.conflict || repeated);
      if (page.nextCursor) seenCursors.current.add(page.nextCursor);
      setCursor(page.nextCursor ?? undefined); setExhausted(page.nextCursor === null);
    } catch (error) { if (alive.current) setReadError(errorMessage(error)); }
    finally { reading.current = false; if (alive.current) setLoading(false); }
  }
  const blocked = change.blocked || scopeConflict;
  const names = new Map(accounts.map(account => [account.id, account.name]));
  return <div className={styles.form}>
    <p>{preview?.relation?.kind === "purchase" ? "이 구매의 지출·환불 전체를 함께 삭제해요. 다른 구매로 연쇄 삭제하지 않아요." : preview?.relation?.kind === "transfer" ? "연결된 이체 출금·입금 두 건을 함께 삭제해요." : "선택한 거래의 삭제 범위를 확인해 주세요."}</p>
    <p>확인한 범위를 목록과 잔액에서 제외해요. 삭제 후 30일 안에는 휴지통에서 전체 묶음을 복구할 수 있어요. 즉시 물리 삭제되는 것은 아니에요.</p>
    {loading && <p role="status">삭제 대상 상세를 확인하는 중…</p>}
    {preview && <p>상세 확인 {rows.length} / 삭제 대상 {preview.transactions.length}건</p>}
    <ul className={styles.candidateList}>{rows.map(item => <li key={item.id}>
      <p>{item.occurredOn} · {item.accountId === null ? "계좌 미지정" : names.get(item.accountId) ?? "계좌 정보 확인 필요"} · {item.kind === "income" ? "수입" : "지출"} {item.amountKrw.toLocaleString("ko-KR")}원</p>
      <p className={styles.memo}>{item.counterpartyName ?? "상대 미확인"}{item.memo ? ` · ${item.memo}` : ""}</p>
    </li>)}</ul>
    {scopeConflict && <Feedback error message="삭제 대상이 다른 화면에서 바뀌었거나 범위를 확인하지 못했어요. 닫고 최신 목록에서 다시 확인해 주세요." />}
    {readError && <Feedback error message={readError} />}
    {preview && !complete && !blocked && <>
      <p>대상 거래를 모두 확인하기 전에는 삭제할 수 없어요. 필요한 상세만 보관하며 장부를 한 페이지씩 조회해요.</p>
      {exhausted ? <Feedback error message="목록 끝까지 확인했지만 삭제 대상 상세가 부족해요. 닫고 목록을 새로고침해 주세요." /> : <button className={styles.button} disabled={loading} onClick={() => { void readNextPage(); }}>삭제 대상 상세 더 불러오기</button>}
    </>}
    {complete && <label className={styles.checkboxLabel}><input type="checkbox" checked={acknowledged} disabled={change.pending || blocked} onChange={event => setAcknowledged(event.target.checked)} />위의 전체 삭제 범위를 확인했어요</label>}
    {change.message && <Feedback error message={change.message} />}
    <div className={styles.actions}><button type="button" className={styles.button} disabled={change.pending} onClick={onClose}>{blocked || readError || exhausted && !complete ? "닫고 목록 확인" : "취소"}</button><button type="button" className={styles.dangerButton} disabled={!complete || !acknowledged || loading || change.pending || blocked} onClick={() => { if (preview && complete && acknowledged) void change.run(() => onDelete(preview)); }}>{change.pending ? "삭제 중…" : "삭제하기"}</button></div>
  </div>;
}
