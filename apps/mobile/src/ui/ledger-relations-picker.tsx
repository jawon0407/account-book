import { useEffect, useRef, useState } from "react";
import { FlatList, Modal, Pressable, View } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import { LocalDateSchema, type Transaction } from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import { errorMessage } from "../api/client-error";
import { Action, Field } from "./form-controls";
import { mergePage, transactionLabel } from "./ledger-presentation";
import { common, colors } from "./theme";

/** Explicit paged selection: loaded rows are never silently treated as the entire ledger. */
export function LedgerRelationsPicker({
  manager,
  kind,
  selected,
  multiple,
  excluded,
  accounts,
  onClose,
  onSelect,
}: {
  manager: SessionManager;
  kind: "income" | "expense";
  selected: Transaction[];
  multiple: boolean;
  excluded: Set<string>;
  accounts: Record<string, string>;
  onClose(): void;
  onSelect(rows: Transaction[]): void;
}) {
  const [rows, setRows] = useState<Transaction[]>([]),
    [chosen, setChosen] = useState(selected),
    [cursor, setCursor] = useState<string | null>(null);
  const [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [filters, setFilters] = useState<{ from?: string; to?: string }>({});
  const [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  const alive = useRef(true),
    pending = useRef(false);
  async function load(next = false, nextFilters = filters) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    if (!next) {
      setRows([]);
      setCursor(null);
    }
    try {
      const result = await manager.transactions(
        next ? (cursor ?? undefined) : undefined,
        { ...nextFilters, type: kind },
      );
      if (alive.current) {
        setRows((old) => (next ? mergePage(old, result.items) : result.items));
        setCursor(result.nextCursor);
      }
    } catch (cause) {
      if (alive.current) setError(errorMessage(cause));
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
  }, []);
  function search() {
    if (
      (from && !LocalDateSchema.safeParse(from).success) ||
      (to && !LocalDateSchema.safeParse(to).success) ||
      (from && to && from > to)
    ) {
      setError(
        "날짜를 YYYY-MM-DD 형식으로, 시작일이 종료일보다 늦지 않게 입력해 주세요.",
      );
      return;
    }
    const value = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
    setFilters(value);
    void load(false, value);
  }
  return (
    <Modal visible animationType="none" onRequestClose={onClose}>
      <SafeAreaView style={common.page}>
        <View
          style={[common.container, { flex: 1, gap: 12, paddingVertical: 16 }]}
        >
          <Text accessibilityRole="header" style={common.title}>
            {kind === "expense" ? "기존 지출 선택" : "실제 입금 선택"}
          </Text>
          <Text style={common.secondary}>
            선택 {chosen.length}건 · 현재 불러온 {rows.length}건
            {cursor ? " · 이전 거래가 더 있어요" : ""}. 다른 연결의 거래는
            제외해요. 전체 자동 선택은 하지 않아요.
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Field
                label="시작일 (선택)"
                value={from}
                onChangeText={setFrom}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.secondary}
                maxLength={10}
                editable={!busy}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Field
                label="종료일 (선택)"
                value={to}
                onChangeText={setTo}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.secondary}
                maxLength={10}
                editable={!busy}
              />
            </View>
          </View>
          <Action
            label="기간으로 찾기 / 다시 불러오기"
            secondary
            disabled={busy}
            action={search}
          />
          {error ? (
            <Text accessibilityRole="alert" style={common.error}>
              {error}
            </Text>
          ) : null}
          <FlatList
            data={rows.filter((row) => !excluded.has(row.id))}
            keyExtractor={(row) => row.id}
            ListEmptyComponent={
              <Text style={common.secondary}>
                {busy
                  ? "거래를 불러오는 중…"
                  : error
                    ? "조회를 완료하지 못했어요."
                    : "이 페이지에는 선택 가능한 거래가 없어요. 기간을 바꾸거나 더 보기를 눌러 주세요."}
              </Text>
            }
            renderItem={({ item }) => {
              const label = transactionLabel(item),
                checked = chosen.some((row) => row.id === item.id);
              return (
                <Pressable
                  accessibilityRole={multiple ? "checkbox" : "radio"}
                  accessibilityState={{ checked, disabled: busy }}
                  disabled={busy}
                  onPress={() =>
                    setChosen((old) =>
                      checked
                        ? old.filter((row) => row.id !== item.id)
                        : multiple
                          ? [...old, item]
                          : [item],
                    )
                  }
                  style={{
                    paddingVertical: 14,
                    borderBottomColor: colors.outline,
                    borderBottomWidth: 1,
                    minHeight: 64,
                    gap: 4,
                  }}
                >
                  <Text style={common.body}>
                    {checked ? "✓ " : ""}
                    {label.title} · {label.amount}
                  </Text>
                  <Text style={common.secondary}>
                    {label.detail} ·{" "}
                    {item.accountId
                      ? (accounts[item.accountId] ?? "계좌 이름 확인 필요")
                      : "계좌 미지정"}
                  </Text>
                </Pressable>
              );
            }}
            ListFooterComponent={
              cursor ? (
                <Action
                  label={busy ? "불러오는 중…" : "이전 거래 더 보기"}
                  secondary
                  disabled={busy}
                  action={() => {
                    void load(true);
                  }}
                />
              ) : null
            }
          />
          <Action
            label={`${chosen.length}건 선택 완료`}
            disabled={busy || !!error || chosen.length > 100}
            action={() => onSelect(chosen)}
          />
          <Action label="선택 취소" secondary action={onClose} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}
