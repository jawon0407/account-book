"use client";
import { useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Account, NotificationReview, Transaction } from "@account-book/contracts";
import { useLedgerApi, useLedgerUser } from "./session.js";
import { coreKeys, resourceQuery } from "./query-options.js";
import { Feedback, Loading } from "./feedback.js";
import { LedgerDialog } from "./dialog.js";
import { ReviewTransactionPicker, reviewEvidence } from "./review-transaction-picker.js";
import { useTransactionChange } from "./transactions/use-transaction-change.js";
import styles from "./ledger.module.css";
function LinkConfirmation({ review, transaction, accounts, onClose, onSaved, onPending }: Readonly<{
  review: NotificationReview; transaction: Transaction; accounts: Account[]; onClose(): void; onSaved(): void; onPending(value: boolean): void;
}>) {
  const api = useLedgerApi();
  const mutation = useMutation({ mutationFn: () => api.notificationReviews.link(review.id, { action: "same", expectedVersion: review.version, transactionId: transaction.id, transactionVersion: transaction.version }), retry: false });
  const change = useTransactionChange(onSaved, onPending);
  return <>
    <p>이 기존 거래에 알림만 연결해요. 원장의 금액·분류·시각은 수정하지 않고 합계에도 더하지 않아요.</p>
    <p>{transaction.counterpartyName ?? "상대 미확인"} · {transaction.amountKrw.toLocaleString("ko-KR")}원</p>
    <p className={styles.hint}>{reviewEvidence(transaction, accounts)}</p>
    {change.message && <Feedback error message={change.message} />}
    <div className={styles.actions}><button className={styles.button} disabled={change.pending} onClick={onClose}>{change.blocked ? "닫고 목록 확인" : "취소"}</button><button className={styles.primary} disabled={change.pending || change.blocked} onClick={() => { void change.run(() => mutation.mutateAsync()); }}>{change.pending ? "연결 중…" : "같은 거래로 연결"}</button></div>
  </>;
}
export function NotificationReviewsPage() {
  const api = useLedgerApi(), user = useLedgerUser(), client = useQueryClient();
  const [state, setState] = useState<"pending" | "same">("pending"), [finding, setFinding] = useState<NotificationReview | null>(null);
  const [selection, setSelection] = useState<{ review: NotificationReview; transaction: Transaction } | null>(null), [pending, setPending] = useState(false), [message, setMessage] = useState("");
  const accounts = useQuery(resourceQuery(user, "accounts", true, api));
  const query = useInfiniteQuery({ queryKey: [...coreKeys(user), "notification-reviews", state], initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => api.notificationReviews.list({ state, ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    getNextPageParam: page => page.nextCursor ?? undefined, retry: false, gcTime: 0 });
  const rows = [...new Map((query.data?.pages.flatMap(p => p.items) ?? []).map(row => [row.id, row])).values()];
  const choices = (accounts.data?.items ?? []) as Account[], loading = accounts.isPending || query.isPending, failed = accounts.isError || query.isError;
  function refresh() { void client.invalidateQueries({ queryKey: coreKeys(user) }); }
  function close() { if (!pending) { setSelection(null); refresh(); } }
  return <>
    <div className={styles.heading}><div><h1>중복 확인</h1><p>후보를 확인하는 동안 기존 기록만 합계에 포함해요. 같은 상대·금액이어도 별개 거래일 수 있어요.</p></div></div>
    <p className={styles.hint}>PC에서는 기존 거래 연결만 할 수 있어요. 별개 거래 확정이나 연결 해제는 Android 앱에서 진행해 주세요.</p>
    {message && <Feedback message={message} />}
    <section className={styles.panel} aria-label="중복 검토 목록">
      <div className={styles.toolbar}><h2>{state === "pending" ? "확인 후보" : "이미 연결한 기록"}</h2><label>검토 상태<select value={state} disabled={pending} onChange={e => { setState(e.target.value as "pending" | "same"); setMessage(""); }}><option value="pending">확인 후보</option><option value="same">이미 연결한 기록</option></select></label><button className={styles.button} disabled={pending || query.isFetching || accounts.isFetching} onClick={refresh}>목록 새로고침</button></div>
      {loading ? <Loading /> : failed ? <Feedback error message="중복 검토 목록을 불러오지 못했어요. 새로고침해 주세요." /> : <ul className={styles.managementList}>{rows.map(row => <li key={row.id}>
        <h3>{row.proposed.counterpartyName ?? "상대 미확인"} · {row.proposed.amountKrw.toLocaleString("ko-KR")}원 · {row.proposed.type === "income" ? "입금" : "출금"}</h3>
        <p className={styles.hint}>알림 제안: {reviewEvidence(row.proposed, choices)}</p>
        <ul className={styles.candidateList}>{row.possible.map(t => <li key={t.id}><p>기존: {t.counterpartyName ?? "상대 미확인"} · {t.amountKrw.toLocaleString("ko-KR")}원 · {reviewEvidence(t, choices)}</p>{row.state === "pending" && <button className={styles.button} disabled={pending} onClick={() => { setMessage(""); setSelection({ review: row, transaction: t }); }}>이 거래와 같아요</button>}</li>)}</ul>
        {row.state === "pending" && <button className={styles.button} disabled={pending} onClick={() => setFinding(row)}>장부에서 다른 거래 찾기</button>}
      </li>)}</ul>}
      {!loading && !failed && !rows.length && <p className={styles.empty}>{state === "pending" ? "확인이 필요한 중복 후보가 없어요." : "이미 연결한 기록이 없어요."}</p>}
      {query.hasNextPage && <div className={styles.pagination}><button className={styles.button} disabled={pending || query.isFetching} onClick={() => { void query.fetchNextPage(); }}>다음 기록 더 보기</button></div>}
    </section>
    {finding && <ReviewTransactionPicker onClose={() => setFinding(null)} onSelect={transaction => { setSelection({ review: finding, transaction }); setFinding(null); setMessage(""); }} />}
    {selection && <LedgerDialog title="같은 거래로 연결할까요?" onClose={close}><LinkConfirmation {...selection} accounts={choices} onPending={setPending} onClose={close} onSaved={() => { setSelection(null); setMessage("기존 거래에 알림을 연결했어요. 새 거래는 만들지 않았어요."); refresh(); }} /></LedgerDialog>}
  </>;
}
