import { useEffect, useMemo, useState, type ReactElement } from "react";
import {
  BackHandler,
  FlatList,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import type { Transaction } from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import { errorMessage } from "../api/client-error";
import { listQuery, type RegisterKind } from "../ledger/register-view";
import type { SearchFilters } from "../ledger/transaction-filters";
import { mergePage } from "./ledger-presentation";
import { Text } from "./app-typography";
import { RegisterChip } from "./register-controls";
import { colors, common } from "./theme";
import type { ReviewFilter } from "./transaction-review-filter";

/** 하루 상세의 요청·커서는 월간 거래 목록과 독립적이며, 시트를 닫으면 폐기한다. */
export function RegisterDaySheet({
  heading,
  visible,
  onClose,
  manager,
  selection,
  direction,
  review,
  day,
  renderItem,
}: {
  heading: ReactElement;
  visible: boolean;
  onClose(): void;
  manager: SessionManager;
  selection: SearchFilters;
  direction: RegisterKind;
  review: ReviewFilter;
  day: string;
  renderItem(info: { item: Transaction; index: number }): ReactElement;
}) {
  const query = useMemo(
    () => listQuery(selection, direction, review, day),
    [selection, direction, review, day],
  );
  const [request, setRequest] = useState<{ cursor?: string }>({});
  const [items, setItems] = useState<Transaction[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(true),
    [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void manager.transactions(request.cursor, query).then(
      (page) => {
        if (!live) return;
        setItems((previous) =>
          request.cursor ? mergePage(previous, page.items) : page.items,
        );
        setNextCursor(page.nextCursor);
        setBusy(false);
      },
      (cause) => {
        if (live) {
          setError(errorMessage(cause));
          setBusy(false);
        }
      },
    );
    return () => {
      live = false;
    };
  }, [manager, query, request]);
  const fetch = (page: { cursor?: string }) => {
    setBusy(true);
    setError(null);
    setRequest(page);
  };
  useEffect(() => {
    if (!visible) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [visible, onClose]);
  if (!visible) return null;
  return (
    <View style={[StyleSheet.absoluteFill, styles.dayOverlay]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="닫기"
        style={StyleSheet.absoluteFill}
        onPress={onClose}
      />
      <View style={styles.daySheet}>
        {heading}
        <FlatList
          style={{ flexGrow: 0 }}
          data={items}
          keyExtractor={(row) => row.id}
          renderItem={renderItem}
          ListHeaderComponent={
            error ? (
              <Text style={common.error} accessibilityRole="alert">
                {error}
              </Text>
            ) : null
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text figmaMetrics style={styles.title}>
                {busy
                  ? "거래 조회 중…"
                  : error
                    ? "일자 내역을 확인하지 못했어요."
                    : "이 날짜에는 거래 내역이 없어요"}
              </Text>
              {!busy && !error && (
                <Text figmaMetrics style={styles.meta}>
                  달력에서 다른 날짜를 선택해 주세요.
                </Text>
              )}
            </View>
          }
          ListFooterComponent={
            error ? (
              <RegisterChip
                label="다시 조회"
                onPress={() => fetch({ ...request })}
              />
            ) : nextCursor ? (
              <RegisterChip
                label="더 보기"
                disabled={busy}
                onPress={() => fetch({ cursor: nextCursor })}
              />
            ) : null
          }
        />
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  dayOverlay: {
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.4)",
  },
  daySheet: {
    backgroundColor: colors.surface,
    maxHeight: "65%",
    padding: 0,
    gap: 0,
  },
  empty: {
    paddingHorizontal: 18,
    paddingVertical: 40,
    gap: 8,
    alignItems: "center",
  },
  title: {
    color: colors.text,
    fontSize: 16,
    lineHeight: 19,
    includeFontPadding: false,
    fontWeight: "700",
  },
  meta: {
    color: colors.secondary,
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
    fontWeight: "500",
  },
});
