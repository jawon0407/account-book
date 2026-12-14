import { useEffect, useRef, useState } from "react";
import { Alert, Modal, View } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type {
  NotificationReview,
  ResolveNotificationReview,
} from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import { Action, FormPage } from "./form-controls";
import { common } from "./theme";
import { ReviewTransactionPicker } from "./review-transaction-picker";
import { reviewEvidence } from "./review-evidence";
import { useReviewAccounts } from "./use-review-accounts";
/** 확정 전 후보 금액은 합산하지 않는다. 실패 응답 후 쓰기를 재전송하지 않고 서버 목록을 다시 읽는다. */
export function NotificationReviewsScreen({
  manager,
  onClose,
}: {
  manager: SessionManager;
  onClose(): void;
}) {
  const accounts = useReviewAccounts(manager);
  const [rows, setRows] = useState<NotificationReview[]>([]),
    [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  const [showLinked, setShowLinked] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null),
    [finding, setFinding] = useState<NotificationReview | null>(null);
  const alive = useRef(true),
    pending = useRef(false);
  async function load(next = false, linked = showLinked) {
    setBusy(true);
    try {
      const result = await manager.notificationReviews(
        linked ? "same" : "pending",
        next ? (cursor ?? undefined) : undefined,
      );
      if (alive.current) {
        setRows((old) =>
          next
            ? [
                ...old,
                ...result.items.filter((r) => !old.some((p) => p.id === r.id)),
              ]
            : result.items,
        );
        setCursor(result.nextCursor);
      }
    } catch {
      if (alive.current)
        setError("목록을 확인하지 못했어요. 다시 불러와 주세요.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
    };
  }, [manager]);
  async function resolve(
    row: NotificationReview,
    value: ResolveNotificationReview,
  ) {
    if (pending.current || busy) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await manager.resolveNotificationReview(row.id, value);
    } catch {
      if (alive.current)
        setError(
          "처리 결과를 다시 확인해 주세요. 이미 처리됐거나 다른 화면에서 수정했을 수 있어요.",
        );
    } finally {
      pending.current = false;
      if (alive.current) await load();
    }
  }
  function confirm(row: NotificationReview, value: ResolveNotificationReview) {
    const selected =
      value.action === "same"
        ? row.possible.find((t) => t.id === value.transactionId)
        : row.proposed;
    const evidence = selected
      ? `\n\n${selected.counterpartyName ?? "상대 미확인"} · ${selected.amountKrw.toLocaleString("ko-KR")}원\n${reviewEvidence(selected, accounts)}`
      : "";
    Alert.alert(
      value.action === "same"
        ? "같은 거래로 연결할까요?"
        : "별개 거래로 기록할까요?",
      (value.action === "same"
        ? "기존 거래를 수정하지 않고 알림만 연결해요."
        : row.state === "same"
          ? "화면에 표시된 현재 원장 금액·상대·시각을 복사해 별개 거래로 만들어요. 실제 내역과 맞는지 확인해 주세요. 원래 거래는 변경하지 않아요."
          : "새 거래가 합계에 추가돼요.") + evidence,
      [
        { text: "취소", style: "cancel" },
        {
          text: "확인",
          onPress: () => {
            void resolve(row, value);
          },
        },
      ],
    );
  }
  return (
    <Modal
      visible
      onRequestClose={() => {
        if (!busy) onClose();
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
          <Text style={common.title}>중복 확인</Text>
          <Text style={common.secondary}>
            유사한 알림을 확인하는 동안 기존 기록만 합계에 포함해요. 같은
            상대·금액이어도 별개 거래일 수 있어요.
          </Text>
          {error ? (
            <Text accessibilityRole="alert" style={common.error}>
              {error}
            </Text>
          ) : null}
          <Action
            label="다시 불러오기"
            secondary
            disabled={busy}
            action={() => {
              setError("");
              void load();
            }}
          />
          <Action
            label={showLinked ? "확인 후보 보기" : "이미 연결한 기록 보기"}
            disabled={busy}
            secondary
            action={() => {
              setRows([]);
              setShowLinked(!showLinked);
              void load(false, !showLinked);
            }}
          />
          {rows
            .filter((row) => showLinked || row.state === "pending")
            .map((row) => (
              <View key={row.id} style={{ gap: 12, paddingVertical: 16 }}>
                <Text style={common.body}>
                  {row.state === "same" ? "연결됨 · " : ""}
                  {row.proposed.counterpartyName ?? "상대 미확인"} ·{" "}
                  {row.proposed.amountKrw.toLocaleString("ko-KR")}원
                </Text>
                <Text style={common.body}>
                  {row.proposed.type === "expense" ? "출금" : "입금"} ·{" "}
                  {reviewEvidence(row.proposed, accounts)}
                </Text>
                {row.possible.map((t) => (
                  <View key={t.id} style={{ gap: 4 }}>
                    <Text style={common.secondary}>
                      기존: {reviewEvidence(t, accounts)} ·{" "}
                      {t.counterpartyName ?? "상대 미확인"} ·{" "}
                      {t.amountKrw.toLocaleString("ko-KR")}원
                    </Text>
                    {row.state === "pending" ? (
                      <Action
                        label="이 거래와 같아요"
                        secondary
                        disabled={busy}
                        action={() =>
                          confirm(row, {
                            action: "same",
                            expectedVersion: row.version,
                            transactionId: t.id,
                            transactionVersion: t.version,
                          })
                        }
                      />
                    ) : null}
                  </View>
                ))}
                {row.state === "pending" ? (
                  <Action
                    label="장부에서 다른 거래 찾기"
                    secondary
                    disabled={busy}
                    action={() => setFinding(row)}
                  />
                ) : null}
                <Action
                  label={
                    row.state === "same"
                      ? "연결을 해제하고 별개 거래로 기록"
                      : "별개 거래예요"
                  }
                  disabled={busy}
                  action={() =>
                    confirm(row, {
                      action: "separate",
                      expectedVersion: row.version,
                      ...(row.state === "same"
                        ? { transactionVersion: row.possible[0]?.version }
                        : {}),
                    })
                  }
                />
              </View>
            ))}
          {!busy && !rows.length ? (
            <Text style={common.secondary}>
              확인이 필요한 중복 후보가 없어요.
            </Text>
          ) : null}
          {cursor ? (
            <Action
              label="다음 기록 더 보기"
              disabled={busy}
              action={() => {
                void load(true);
              }}
            />
          ) : null}
          {finding ? (
            <ReviewTransactionPicker
              manager={manager}
              onClose={() => setFinding(null)}
              onSelect={(t) => {
                const candidate = finding;
                setFinding(null);
                confirm(
                  { ...candidate, possible: [t] },
                  {
                    action: "same",
                    expectedVersion: candidate.version,
                    transactionId: t.id,
                    transactionVersion: t.version,
                  },
                );
              }}
            />
          ) : null}
        </FormPage>
      </SafeAreaView>
    </Modal>
  );
}
