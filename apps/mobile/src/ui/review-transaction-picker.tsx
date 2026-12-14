import { useEffect, useRef, useState } from "react";
import { Modal, View } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Transaction } from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import { Action, Field, FormPage } from "./form-controls";
import { common } from "./theme";
import { reviewEvidence } from "./review-evidence";
import { useReviewAccounts } from "./use-review-accounts";
/** 자동 후보 범위 밖이나 나중에 확정한 거래도 사용자가 직접 찾아 연결할 수 있다. */
export function ReviewTransactionPicker({
  manager,
  onClose,
  onSelect,
}: {
  manager: SessionManager;
  onClose(): void;
  onSelect(t: Transaction): void;
}) {
  const accounts = useReviewAccounts(manager);
  const [rows, setRows] = useState<Transaction[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [query, setQuery] = useState<{ from?: string; to?: string }>({});
  const alive = useRef(true),
    pending = useRef(false);
  async function load(next = false, filter = query) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await manager.transactions(
        next ? (cursor ?? undefined) : undefined,
        filter,
      );
      if (alive.current) {
        setRows((old) => (next ? [...old, ...result.items] : result.items));
        setCursor(result.nextCursor);
        setQuery(filter);
      }
    } catch {
      if (alive.current)
        setError("날짜 형식(YYYY-MM-DD)과 연결 상태를 확인해 주세요.");
    } finally {
      pending.current = false;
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
  return (
    <Modal visible onRequestClose={onClose}>
      <SafeAreaView style={common.page}>
        <FormPage>
          <Action label="후보로 돌아가기" secondary action={onClose} />
          <Text style={common.title}>연결할 입출금 찾기</Text>
          <Field
            label="시작일 (선택)"
            value={from}
            onChangeText={setFrom}
            editable={!busy}
            placeholder="YYYY-MM-DD"
          />
          <Field
            label="종료일 (선택)"
            value={to}
            onChangeText={setTo}
            editable={!busy}
            placeholder="YYYY-MM-DD"
          />
          <Action
            label="검색"
            disabled={busy}
            action={() => {
              void load(false, {
                ...(from ? { from } : {}),
                ...(to ? { to } : {}),
              });
            }}
          />
          {error ? <Text style={common.error}>{error}</Text> : null}
          {rows
            .filter((t) => t.kind === "income" || t.kind === "expense")
            .map((t) => (
              <View key={t.id} style={{ gap: 8, paddingVertical: 8 }}>
                <Text style={common.body}>
                  {reviewEvidence(t, accounts)} ·{" "}
                  {t.counterpartyName ?? "상대 미확인"} ·{" "}
                  {t.amountKrw.toLocaleString("ko-KR")}원 ·{" "}
                  {t.kind === "income" ? "수입" : "지출"}
                </Text>
                <Action
                  label="이 거래 선택"
                  secondary
                  disabled={busy}
                  action={() => onSelect(t)}
                />
              </View>
            ))}
          {cursor ? (
            <Action
              label="이전 거래 더 보기"
              disabled={busy}
              action={() => {
                void load(true);
              }}
            />
          ) : null}
        </FormPage>
      </SafeAreaView>
    </Modal>
  );
}
