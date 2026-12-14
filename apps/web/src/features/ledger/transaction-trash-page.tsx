"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  TransactionTrashBatch,
  TransactionTrashSummary,
} from "@account-book/contracts";
import { useLedgerApi, useLedgerUser } from "./session.js";
import { coreKeys } from "./query-options.js";
import { Feedback, Loading } from "./feedback.js";
import { LedgerDialog } from "./dialog.js";
import { useTransactionChange } from "./transactions/use-transaction-change.js";
import styles from "./ledger.module.css";

function BatchTransactions({
  batch,
}: Readonly<{ batch: TransactionTrashBatch }>) {
  return (
    <ul className={styles.candidateList}>
      {batch.transactions.map((row) => (
        <li key={row.id}>
          <p>
            {row.occurredOn} · {row.kind === "income" ? "수입" : "지출"}{" "}
            {row.amountKrw.toLocaleString("ko-KR")}원 ·{" "}
            {row.counterpartyName ?? "상대 미확인"}
          </p>
          {row.memo && <p className={styles.memo}>{row.memo}</p>}
        </li>
      ))}
    </ul>
  );
}
function RestoreConfirmation({
  batch,
  onClose,
  onSaved,
  onPending,
}: Readonly<{
  batch: TransactionTrashBatch;
  onClose(): void;
  onSaved(): void;
  onPending(value: boolean): void;
}>) {
  const api = useLedgerApi(),
    [acknowledged, setAcknowledged] = useState(false);
  const mutation = useMutation({
    mutationFn: () =>
      api.trash.restore(batch.id, { expectedVersion: batch.version }),
    retry: false,
  });
  const change = useTransactionChange(onSaved, onPending);
  return (
    <div className={styles.form}>
      <p>
        원래 ID·날짜·연결로 {batch.transactions.length}건을 함께 복구해요.
        일부만 복구하지 않으며 새 거래를 만들지 않아요.
      </p>
      <p>
        복구 기한:{" "}
        <time dateTime={batch.restoreUntil}>
          {new Date(batch.restoreUntil).toLocaleString("ko-KR", {
            timeZone: "UTC",
            hour12: false,
          })}{" "}
          (UTC)
        </time>
      </p>
      <p>
        표시 후 기한이나 상태가 바뀔 수 있어요. 복구 가능 여부는 서버가
        마지막으로 확인해요.
      </p>
      <BatchTransactions batch={batch} />
      <label className={styles.checkboxLabel}>
        <input
          type="checkbox"
          checked={acknowledged}
          disabled={change.pending || change.blocked}
          onChange={(event) => setAcknowledged(event.target.checked)}
        />
        위의 전체 복구 범위를 확인했어요
      </label>
      {change.message && <Feedback error message={change.message} />}
      <div className={styles.actions}>
        <button
          className={styles.button}
          disabled={change.pending}
          onClick={onClose}
        >
          {change.blocked ? "닫고 목록 확인" : "취소"}
        </button>
        <button
          className={styles.primary}
          disabled={!acknowledged || change.pending || change.blocked}
          onClick={() => {
            if (acknowledged) void change.run(() => mutation.mutateAsync());
          }}
        >
          {change.pending ? "복구 중…" : "전체 묶음 복구"}
        </button>
      </div>
    </div>
  );
}

function RestoreDetails({
  selection,
  onClose,
  onSaved,
  onPending,
}: Readonly<{
  selection: TransactionTrashSummary;
  onClose(): void;
  onSaved(): void;
  onPending(value: boolean): void;
}>) {
  const api = useLedgerApi(),
    user = useLedgerUser();
  const query = useQuery({
    queryKey: [
      ...coreKeys(user),
      "trash-detail",
      selection.id,
      selection.version,
    ],
    queryFn: ({ signal }) => api.trash.get(selection.id, signal),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (query.isPending)
    return (
      <>
        <Loading />
        <button className={styles.button} onClick={onClose}>
          취소
        </button>
      </>
    );
  if (
    query.isError ||
    query.data.version !== selection.version ||
    query.data.restoredAt !== null ||
    query.data.transactions.length !== selection.transactionCount
  )
    return (
      <>
        <Feedback
          error
          message="복구 범위가 바뀌었거나 상세를 불러오지 못했어요. 닫고 목록을 다시 확인해 주세요."
        />
        <button className={styles.button} onClick={onClose}>
          닫고 목록 확인
        </button>
      </>
    );
  return (
    <RestoreConfirmation
      batch={query.data}
      onClose={onClose}
      onSaved={onSaved}
      onPending={onPending}
    />
  );
}

/** One bounded summary page; full snapshots are loaded only for the selected confirmation. */
export function TransactionTrashPage() {
  const api = useLedgerApi(),
    user = useLedgerUser(),
    client = useQueryClient();
  const [selection, setSelection] = useState<TransactionTrashSummary | null>(
      null,
    ),
    [pending, setPending] = useState(false),
    [message, setMessage] = useState("");
  const [cursors, setCursors] = useState<Array<string | undefined>>([
    undefined,
  ]);
  const cursor = cursors.at(-1);
  const query = useQuery({
    queryKey: [...coreKeys(user), "transaction-trash", cursor],
    queryFn: ({ signal }) =>
      api.trash.list({ limit: 20, ...(cursor ? { cursor } : {}) }, signal),
    retry: false,
    gcTime: 0,
  });
  const next = query.data?.nextCursor,
    repeated = !!next && cursors.includes(next);
  function refresh() {
    setCursors([undefined]);
    void client.invalidateQueries({ queryKey: coreKeys(user) });
  }
  function close() {
    if (!pending) {
      setSelection(null);
      refresh();
    }
  }
  return (
    <>
      <div className={styles.heading}>
        <div>
          <h1>휴지통</h1>
          <p>
            삭제 후 30일 안에 전체 묶음을 복구할 수 있어요. 기한이 지나 목록에서
            사라져도 물리 삭제·백업 제거가 완료됐다는 뜻은 아니에요.
          </p>
        </div>
      </div>
      {message && <Feedback message={message} />}
      <section className={styles.panel} aria-label="복구 가능한 거래 묶음">
        <div className={styles.toolbar}>
          <h2>삭제한 기록</h2>
          <button
            className={styles.button}
            disabled={pending || query.isFetching}
            onClick={refresh}
          >
            휴지통 새로고침
          </button>
        </div>
        {query.isPending ? (
          <Loading />
        ) : query.isError ? (
          <Feedback
            error
            message="휴지통을 불러오지 못했어요. 연결을 확인하고 새로고침해 주세요."
          />
        ) : query.data.items.length ? (
          <ul className={styles.managementList}>
            {query.data.items.map((batch) => (
              <li key={batch.id}>
                <h3>
                  {batch.relation?.kind === "purchase"
                    ? "구매·환불 묶음"
                    : batch.relation?.kind === "transfer"
                      ? "이체 묶음"
                      : "거래"}{" "}
                  · {batch.transactionCount}건
                </h3>
                <p>
                  삭제 시각:{" "}
                  <time dateTime={batch.deletedAt}>
                    {new Date(batch.deletedAt).toLocaleString("ko-KR", {
                      timeZone: "UTC",
                      hour12: false,
                    })}{" "}
                    (UTC)
                  </time>
                </p>
                <p>
                  복구 기한:{" "}
                  <time dateTime={batch.restoreUntil}>
                    {new Date(batch.restoreUntil).toLocaleString("ko-KR", {
                      timeZone: "UTC",
                      hour12: false,
                    })}{" "}
                    (UTC)
                  </time>
                </p>
                <button
                  className={styles.button}
                  disabled={pending || query.isFetching}
                  onClick={() => {
                    setMessage("");
                    setSelection(batch);
                  }}
                >
                  복구 범위 확인
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty}>지금 복구 가능한 기록이 없어요.</p>
        )}
        <div className={styles.actions}>
          <button
            className={styles.button}
            disabled={pending || query.isFetching || cursors.length < 2}
            onClick={() => setCursors((value) => value.slice(0, -1))}
          >
            이전 페이지
          </button>
          <span>페이지 {cursors.length}</span>
          <button
            className={styles.button}
            disabled={
              pending || query.isFetching || query.isError || !next || repeated
            }
            onClick={() => {
              if (next && !repeated) setCursors((value) => [...value, next]);
            }}
          >
            다음 페이지
          </button>
        </div>
        {repeated && (
          <Feedback
            error
            message="페이지 정보가 반복됐어요. 새로고침한 뒤 다시 확인해 주세요."
          />
        )}
      </section>
      {selection && (
        <LedgerDialog title="전체 묶음을 복구할까요?" onClose={close}>
          <RestoreDetails
            selection={selection}
            onClose={close}
            onPending={setPending}
            onSaved={() => {
              setSelection(null);
              setMessage(
                "원래 기록과 연결을 함께 복구했어요. 거래·잔액·통계를 다시 확인합니다.",
              );
              refresh();
            }}
          />
        </LedgerDialog>
      )}
    </>
  );
}
