import { useEffect, useRef, useState } from "react";
import { Alert, Modal, View } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type {
  Transaction,
  TransactionTrashPreview,
} from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import {
  completeRelationPreview,
  relationFailure,
  relationSessionMatches,
} from "../ledger/relations-model";
import { Action, FormPage } from "./form-controls";
import { transactionLabel } from "./ledger-presentation";
import { common, colors } from "./theme";

/** No delete request is sent until the exact server scope is displayed and explicitly confirmed. */
export function LedgerRelationsDeleteScreen({
  manager,
  transactionId,
  snapshots,
  onClose,
  onDeleted,
}: {
  manager: SessionManager;
  transactionId: string;
  snapshots: Transaction[];
  onClose(): void;
  onDeleted(): void;
}) {
  const [preview, setPreview] = useState<TransactionTrashPreview | null>(null),
    [rows, setRows] = useState<Transaction[]>([]);
  const [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [acknowledged, setAcknowledged] = useState(false),
    [blocked, setBlocked] = useState(false);
  const alive = useRef(true),
    pending = useRef(false);
  const [sessionScope] = useState(() => manager.snapshot());
  useEffect(() => {
    alive.current = true;
    void manager
      .previewTrash({ transactionId })
      .then(async (value) => {
        if (
          !alive.current ||
          !relationSessionMatches(sessionScope, manager.snapshot())
        )
          return;
        if (value.transactionId !== transactionId)
          throw new Error("Preview root mismatch");
        const selected = await completeRelationPreview(value, snapshots, {
          transfer: (id) => manager.transfer(id),
          purchase: (id) => manager.purchase(id),
        });
        if (
          alive.current &&
          relationSessionMatches(sessionScope, manager.snapshot())
        ) {
          setRows(selected);
          setPreview(value);
        }
      })
      .catch((cause) => {
        if (alive.current) setError(relationFailure(cause).message);
      })
      .finally(() => {
        if (alive.current) setBusy(false);
      });
    return () => {
      alive.current = false;
    };
  }, []);
  async function remove() {
    if (
      !alive.current ||
      !preview ||
      !acknowledged ||
      pending.current ||
      blocked ||
      !relationSessionMatches(sessionScope, manager.snapshot())
    )
      return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await manager.deleteBundle(preview);
      if (alive.current) onDeleted();
    } catch (cause) {
      if (alive.current) {
        setError(relationFailure(cause).message);
        setBlocked(true);
      }
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  function confirm() {
    if (!preview || !acknowledged || busy || blocked) return;
    Alert.alert(
      `${rows.length}건을 휴지통으로 옮길까요?`,
      "아래에서 확인한 거래와 연결만 목록·집계에서 제외해요. 30일 안에는 전체 묶음을 복구할 수 있어요. 즉시 물리 삭제되는 것은 아니에요.",
      [
        { text: "취소", style: "cancel" },
        {
          text: `${rows.length}건 삭제`,
          style: "destructive",
          onPress: () => {
            void remove();
          },
        },
      ],
    );
  }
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
          <Text accessibilityRole="header" style={common.title}>
            삭제 범위 확인
          </Text>
          <Text style={common.secondary}>
            {busy && !preview
              ? "서버에서 연결된 전체 범위를 확인하는 중…"
              : preview?.relation?.kind === "purchase"
                ? "이 구매의 지출·환불을 함께 삭제해요. 다른 구매로 연쇄 삭제하지 않아요."
                : preview?.relation?.kind === "transfer"
                  ? "이체로 연결된 실제 출금·입금을 함께 삭제해요."
                  : "선택한 거래 한 건만 삭제해요."}
          </Text>
          {rows.map((row) => {
            const label = transactionLabel(row);
            return (
              <View
                key={row.id}
                style={{
                  gap: 6,
                  paddingVertical: 12,
                  borderBottomColor: colors.outline,
                  borderBottomWidth: 1,
                }}
              >
                <Text style={common.body}>
                  {label.title} · {label.amount}
                </Text>
                <Text style={common.secondary}>{label.detail}</Text>
              </View>
            );
          })}
          {preview ? (
            <>
              <Text style={common.body}>삭제 대상 총 {rows.length}건</Text>
              <Action
                label="위의 전체 삭제 범위를 확인했어요"
                checked={acknowledged}
                secondary
                disabled={busy || blocked}
                action={() => setAcknowledged((value) => !value)}
              />
            </>
          ) : null}
          {error ? (
            <Text accessibilityRole="alert" style={common.error}>
              {error}
            </Text>
          ) : null}
          <Action
            label={busy && preview ? "삭제 중…" : "확인한 범위 삭제"}
            disabled={busy || !preview || !acknowledged || blocked}
            action={confirm}
          />
          <Action
            label={blocked || !preview ? "닫고 목록 다시 확인" : "삭제 취소"}
            secondary
            disabled={busy && !!preview}
            action={onClose}
          />
        </FormPage>
      </SafeAreaView>
    </Modal>
  );
}
