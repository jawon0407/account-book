import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, Modal, View } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type {
  PurchaseGroup,
  Transaction,
  TransactionTrashBatch,
  TransferLink,
} from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import {
  RelationPages,
  relationFailure,
  relationVersions,
  relationSessionMatches,
  type RelationTab,
} from "../ledger/relations-model";
import { errorMessage } from "../api/client-error";
import { Action, FormPage } from "./form-controls";
import { transactionLabel } from "./ledger-presentation";
import { LedgerRelationsEditScreen } from "./ledger-relations-edit-screen";
import { LedgerRelationsDeleteScreen } from "./ledger-relations-delete-screen";
import { common, colors } from "./theme";

type Editor = { mode: "transfer" | "purchase"; original?: PurchaseGroup };
type Detail =
  | { kind: "transfers"; row: TransferLink }
  | { kind: "purchases"; row: PurchaseGroup }
  | { kind: "trash"; row: TransactionTrashBatch };
/** Independent bounded tabs; full transaction snapshots are fetched only after selection. */
export function LedgerRelationsScreen({
  manager,
  initial,
  initialTab = "transfers",
  onClose,
}: {
  manager: SessionManager;
  initial?: Transaction;
  initialTab?: RelationTab;
  onClose(): void;
}) {
  const [tab, setTab] = useState<RelationTab>(initialTab);
  const [pages] = useState(
    () =>
      new RelationPages(
        {
          transfers: (q) => manager.transfers(q),
          purchases: (q) => manager.purchases(q),
          trash: (q) => manager.trash(q),
        },
        initial?.id,
      ),
  );
  const state = useSyncExternalStore(pages.subscribe, pages.snapshot),
    current = state[tab];
  const [accounts, setAccounts] = useState<Record<string, string>>({}),
    [accountError, setAccountError] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null),
    [detailBusy, setDetailBusy] = useState(false),
    [detailError, setDetailError] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [blocked, setBlocked] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null),
    [deleting, setDeleting] = useState<string | null>(null);
  const alive = useRef(true),
    pending = useRef(false),
    detailEpoch = useRef(0),
    tabChosen = useRef(false);
  const [sessionScope] = useState(() => manager.snapshot());
  const sameOwner = () =>
    alive.current && relationSessionMatches(sessionScope, manager.snapshot());
  function clearDetail() {
    detailEpoch.current++;
    setDetail(null);
    setDetailBusy(false);
    setDetailError("");
  }
  useEffect(() => {
    alive.current = true;
    void manager
      .accounts(true)
      .then((value) => {
        if (sameOwner())
          setAccounts(
            Object.fromEntries(value.items.map((row) => [row.id, row.name])),
          );
      })
      .catch((cause) => {
        if (sameOwner()) setAccountError(errorMessage(cause));
      });
    if (initial) {
      void pages.load("transfers");
      void pages.load("purchases").then(() => {
        if (
          sameOwner() &&
          !tabChosen.current &&
          pages.snapshot().purchases.data?.items.length
        )
          setTab("purchases");
      });
    }
    return () => {
      alive.current = false;
      detailEpoch.current++;
      pages.reset();
    };
  }, []);
  useEffect(() => {
    if (!current.data && !current.busy && !current.error) void pages.load(tab);
  }, [tab, current.data, current.busy, current.error, pages]);
  function refresh() {
    clearDetail();
    setBlocked(false);
    setError("");
    pages.reset();
    void pages.load(tab);
    if (initial && tab !== "trash")
      void pages.load(tab === "transfers" ? "purchases" : "transfers");
  }
  async function loadDetail(id: string, version: number) {
    if (!sameOwner()) return;
    const epoch = ++detailEpoch.current;
    setDetail(null);
    setDetailBusy(true);
    setDetailError("");
    try {
      const value: Detail =
        tab === "transfers"
          ? { kind: tab, row: await manager.transfer(id) }
          : tab === "purchases"
            ? { kind: tab, row: await manager.purchase(id) }
            : { kind: tab, row: await manager.trashDetail(id) };
      if (!sameOwner() || epoch !== detailEpoch.current) return;
      if (
        value.row.id !== id ||
        value.row.version !== version ||
        (value.kind === "trash" && value.row.restoredAt !== null)
      ) {
        setDetailError(
          "목록을 읽은 뒤 상태가 바뀌었어요. 현재 목록을 다시 불러와 주세요.",
        );
        return;
      }
      setDetail(value);
    } catch (cause) {
      if (sameOwner() && epoch === detailEpoch.current)
        setDetailError(errorMessage(cause));
    } finally {
      if (sameOwner() && epoch === detailEpoch.current) setDetailBusy(false);
    }
  }
  async function mutate(operation: () => Promise<unknown>) {
    if (!sameOwner() || pending.current || blocked) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await operation();
      if (sameOwner()) refresh();
    } catch (cause) {
      if (sameOwner()) {
        setError(relationFailure(cause).message);
        setBlocked(true);
      }
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function unlink(
    row: TransferLink | PurchaseGroup,
    kind: "transfer" | "purchase",
  ) {
    Alert.alert(
      "연결만 해제할까요?",
      "아래에서 확인한 실제 지출·입금 거래와 원래 날짜는 그대로 남아요. 이체 원금 또는 환불 집계만 달라져요.",
      [
        { text: "취소", style: "cancel" },
        {
          text: "연결 해제",
          onPress: () => {
            void mutate(() =>
              kind === "transfer"
                ? manager.unlinkTransferLink(row.id, {
                    expectedVersion: row.version,
                    transactions: relationVersions(row.transactions),
                  })
                : manager.unlinkPurchaseGroup(row.id, {
                    expectedVersion: row.version,
                    transactions: relationVersions(row.transactions),
                  }),
            );
          },
        },
      ],
    );
  }
  function restore(row: TransactionTrashBatch) {
    Alert.alert(
      row.transactions.length + "건을 함께 복구할까요?",
      "아래에서 확인한 전체 범위를 원래 ID·날짜·연결로 복구해요. 기한과 현재 상태는 서버가 최종 확인해요.",
      [
        { text: "취소", style: "cancel" },
        {
          text: "전체 묶음 복구",
          onPress: () => {
            void mutate(() =>
              manager.restoreBundle(row.id, { expectedVersion: row.version }),
            );
          },
        },
      ],
    );
  }
  const snapshots = [
    ...(initial ? [initial] : []),
    ...(detail?.kind !== "trash" ? (detail?.row.transactions ?? []) : []),
  ];
  const linkedIds = new Set(
    detail?.kind !== "trash"
      ? detail?.row.transactions.map((row) => row.id)
      : [],
  );
  const excluded = new Set(
    [...linkedIds].filter(
      (id) => !editor?.original?.transactions.some((row) => row.id === id),
    ),
  );
  const initialLinked =
    !!initial &&
    !!(
      state.transfers.data?.items.length || state.purchases.data?.items.length
    );
  const disabled = busy || blocked || detailBusy;
  function closeEditor() {
    setEditor(null);
    refresh();
  }
  function switchTab(next: RelationTab) {
    tabChosen.current = true;
    clearDetail();
    setTab(next);
  }
  const nextCursor = current.data?.nextCursor;
  return (
    <Modal
      visible
      animationType="none"
      onRequestClose={() => {
        if (!pending.current) onClose();
      }}
    >
      <SafeAreaView style={common.page}>
        <FormPage>
          <Action
            label="장부로 돌아가기"
            secondary
            disabled={busy}
            action={onClose}
          />
          <Text accessibilityRole="header" style={common.title}>
            {initial ? "거래 연결·삭제" : "이체·구매·휴지통"}
          </Text>
          {initial ? (
            <View style={{ gap: 6 }}>
              <RelationRows rows={[initial]} accounts={accounts} />
              <Action
                label="이 거래의 전체 삭제 범위 확인"
                secondary
                disabled={disabled}
                action={() => setDeleting(initial.id)}
              />
            </View>
          ) : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {(
              [
                { id: "transfers", label: "내 계좌 이체" },
                { id: "purchases", label: "구매·환불" },
                { id: "trash", label: "휴지통" },
              ] as const
            ).map((item) => (
              <Action
                key={item.id}
                label={item.label}
                checked={tab === item.id}
                secondary
                disabled={busy}
                action={() => switchTab(item.id)}
              />
            ))}
          </View>
          {current.busy ? (
            <Text accessibilityLiveRegion="polite" style={common.secondary}>
              현재 탭의 목록을 확인하는 중…
            </Text>
          ) : null}
          {current.error ? (
            <Text accessibilityRole="alert" style={common.error}>
              {current.error} 다른 탭은 별도로 확인할 수 있어요.
            </Text>
          ) : null}
          {accountError ? (
            <Text style={common.secondary}>
              계좌 이름을 불러오지 못했어요. 거래 상세와 다른 탭은 계속 확인할
              수 있어요.
            </Text>
          ) : null}
          {error ? (
            <Text accessibilityRole="alert" style={common.error}>
              {error}
            </Text>
          ) : null}
          <Action
            label="현재 목록 다시 불러오기"
            secondary
            disabled={busy || current.busy}
            action={refresh}
          />
          {initialLinked && tab !== "trash" ? (
            <Text style={common.secondary}>
              이 거래는 이미 연결에 포함돼 있어요. 금액·방향·계좌 변경 전 연결을
              해제해 주세요.
            </Text>
          ) : null}
          {tab !== "trash" ? (
            <>
              <Text style={common.secondary}>
                {tab === "transfers"
                  ? "내 서로 다른 계좌의 기존 지출·입금을 연결해요. 새 거래를 만들거나 날짜를 맞추지 않아요."
                  : "같은 구매의 기존 지출·실제 환불 입금을 배분해요. 환불을 새 수입으로 중복 생성하지 않아요."}
              </Text>
              <Action
                label={
                  tab === "transfers"
                    ? "기존 거래로 이체 연결"
                    : "기존 거래로 구매·환불 묶기"
                }
                disabled={disabled || initialLinked}
                action={() =>
                  setEditor({
                    mode: tab === "transfers" ? "transfer" : "purchase",
                  })
                }
              />
            </>
          ) : (
            <Text style={common.secondary}>
              삭제 후 30일 미만인 묶음만 전체 복구할 수 있어요. 복구 기한과 실제
              데이터·백업 정리 시점은 다를 수 있어요.
            </Text>
          )}
          {!current.busy &&
          !current.error &&
          current.data?.items.length === 0 ? (
            <Text style={common.body}>이 페이지에 표시할 기록이 없어요.</Text>
          ) : null}
          {tab === "transfers"
            ? state.transfers.data?.items.map((link) => (
                <View key={link.id} style={section}>
                  <Text style={common.body}>
                    이체 원금 {link.principalKrw.toLocaleString("ko-KR")}원 ·
                    수수료 {link.feeKrw.toLocaleString("ko-KR")}원
                  </Text>
                  <Action
                    label="이체 상세 보기"
                    secondary
                    disabled={disabled || current.busy || !!current.error}
                    action={() => {
                      void loadDetail(link.id, link.version);
                    }}
                  />
                </View>
              ))
            : tab === "purchases"
              ? state.purchases.data?.items.map((group) => (
                  <View key={group.id} style={section}>
                    <Text style={common.body}>
                      {group.title} · {group.transactionCount}건 · 배분{" "}
                      {group.allocationCount}개
                    </Text>
                    <Action
                      label="구매·환불 상세 보기"
                      secondary
                      disabled={disabled || current.busy || !!current.error}
                      action={() => {
                        void loadDetail(group.id, group.version);
                      }}
                    />
                  </View>
                ))
              : state.trash.data?.items.map((batch) => (
                  <View key={batch.id} style={section}>
                    <Text style={common.body}>
                      {batch.relation?.kind === "purchase"
                        ? "구매 묶음"
                        : batch.relation?.kind === "transfer"
                          ? "이체 묶음"
                          : "거래"}{" "}
                      · {batch.transactionCount}건
                    </Text>
                    <Text style={common.secondary}>
                      복구 기한:{" "}
                      {new Date(batch.restoreUntil).toLocaleString("ko-KR", {
                        timeZone: "UTC",
                      })}{" "}
                      (UTC)
                    </Text>
                    <Action
                      label="복구 범위 상세 보기"
                      secondary
                      disabled={disabled || current.busy || !!current.error}
                      action={() => {
                        void loadDetail(batch.id, batch.version);
                      }}
                    />
                  </View>
                ))}
          <Text style={common.secondary}>페이지 {current.cursors.length}</Text>
          <Action
            label="이전 페이지"
            secondary
            disabled={busy || current.busy || current.cursors.length < 2}
            action={() => {
              clearDetail();
              void pages.load(tab, "previous");
            }}
          />
          <Action
            label="다음 페이지"
            secondary
            disabled={
              busy ||
              current.busy ||
              !!current.error ||
              !nextCursor ||
              current.cursors.includes(nextCursor)
            }
            action={() => {
              clearDetail();
              void pages.load(tab, "next");
            }}
          />
          {detailBusy ? (
            <Text accessibilityLiveRegion="polite">
              선택한 묶음의 상세를 확인하는 중…
            </Text>
          ) : null}
          {detailError ? (
            <Text accessibilityRole="alert" style={common.error}>
              {detailError}
            </Text>
          ) : null}
          {detail && detail.kind === tab ? (
            <View style={section}>
              <Text accessibilityRole="header" style={common.title}>
                선택한 전체 범위 · {detail.row.transactions.length}건
              </Text>
              <RelationRows
                rows={detail.row.transactions}
                accounts={accounts}
              />
              {detail.kind === "transfers" ? (
                <>
                  <Action
                    label="이체 연결만 해제"
                    secondary
                    disabled={disabled}
                    action={() => unlink(detail.row, "transfer")}
                  />
                  <Action
                    label="두 거래 삭제 범위 확인"
                    secondary
                    disabled={disabled}
                    action={() => setDeleting(detail.row.expenseTransactionId)}
                  />
                </>
              ) : detail.kind === "purchases" ? (
                <>
                  {detail.row.allocations.map((item, index) => (
                    <Text key={index} style={common.secondary}>
                      {
                        detail.row.transactions.find(
                          (row) => row.id === item.expenseTransactionId,
                        )?.occurredOn
                      }{" "}
                      지출 ←{" "}
                      {
                        detail.row.transactions.find(
                          (row) => row.id === item.incomeTransactionId,
                        )?.occurredOn
                      }{" "}
                      입금 · {item.amountKrw.toLocaleString("ko-KR")}원{" "}
                      {item.component === "compensation"
                        ? "(보상)"
                        : item.component === "refund"
                          ? "(원금)"
                          : ""}
                    </Text>
                  ))}
                  <Action
                    label="구매·환불 배분 편집"
                    secondary
                    disabled={disabled}
                    action={() =>
                      setEditor({ mode: "purchase", original: detail.row })
                    }
                  />
                  <Action
                    label="구매 연결만 해제"
                    secondary
                    disabled={disabled}
                    action={() => unlink(detail.row, "purchase")}
                  />
                  <Action
                    label="이 구매 전체 삭제 범위 확인"
                    secondary
                    disabled={disabled}
                    action={() => setDeleting(detail.row.transactions[0]!.id)}
                  />
                </>
              ) : (
                <>
                  <Text style={common.secondary}>
                    복구 기한:{" "}
                    {new Date(detail.row.restoreUntil).toLocaleString("ko-KR", {
                      timeZone: "UTC",
                    })}{" "}
                    (UTC). 서버가 최종 확인해요.
                  </Text>
                  <Action
                    label={detail.row.transactions.length + "건 전체 복구"}
                    disabled={disabled}
                    action={() => restore(detail.row)}
                  />
                </>
              )}
            </View>
          ) : null}
        </FormPage>
        {editor ? (
          <LedgerRelationsEditScreen
            manager={manager}
            mode={editor.mode}
            {...(editor.original
              ? { original: editor.original }
              : initial
                ? { initial }
                : {})}
            accounts={accounts}
            excluded={excluded}
            onClose={closeEditor}
            onSaved={closeEditor}
          />
        ) : null}
        {deleting ? (
          <LedgerRelationsDeleteScreen
            manager={manager}
            transactionId={deleting}
            snapshots={snapshots}
            onClose={() => {
              setDeleting(null);
              refresh();
            }}
            onDeleted={() => {
              setDeleting(null);
              if (initial) onClose();
              else {
                switchTab("trash");
                pages.reset();
                void pages.load("trash");
              }
            }}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}
const section = {
  gap: 12,
  paddingVertical: 20,
  borderTopWidth: 1,
  borderTopColor: colors.outline,
} as const;
function RelationRows({
  rows,
  accounts,
}: {
  rows: Transaction[];
  accounts: Record<string, string>;
}) {
  return (
    <View style={{ gap: 12 }}>
      {rows.map((row) => {
        const label = transactionLabel(row);
        return (
          <View key={row.id} style={{ gap: 4 }}>
            <Text style={common.body}>
              {label.title} · {label.amount}
            </Text>
            <Text style={common.secondary}>
              {label.detail} ·{" "}
              {row.accountId
                ? (accounts[row.accountId] ?? "계좌 이름 확인 필요")
                : "계좌 미지정"}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
