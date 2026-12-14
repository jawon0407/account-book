import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type {
  LedgerSummary,
  LedgerSummaryQuery,
} from "@account-book/contracts";
import { useEffect, useState } from "react";
import type { SessionManager } from "../auth/session-manager";
import { formatLedgerKrw } from "../ledger/ledger-summary-model";
import { calendarWeeks, selectedCalendarDay } from "../ledger/register-view";
import type { SearchFilters } from "../ledger/transaction-filters";
import { cashFlowInk, colors, common } from "./theme";
import selectedIcon from "../../assets/navigation/register-check.png";
import closeIcon from "../../assets/navigation/register-close.png";
import { dayCashflow } from "../ledger/register-view";

export const dateTitle = (day: string, weekday = false) =>
  new Intl.DateTimeFormat(
    "ko-KR",
    weekday
      ? { timeZone: "UTC", month: "long", day: "numeric", weekday: "long" }
      : { timeZone: "UTC", year: "numeric", month: "long" },
  ).format(new Date(day + "T00:00:00Z"));
export function RegisterChip({
  label,
  onPress,
  selected = false,
  disabled = false,
  variant = "default",
  accessibilityLabel,
  filterHeight = 38,
  outlinedFilter = false,
}: {
  label: string;
  onPress(): void;
  selected?: boolean;
  disabled?: boolean;
  variant?: "default" | "plain" | "filter" | "outlined";
  accessibilityLabel?: string;
  filterHeight?: number;
  outlinedFilter?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      hitSlop={
        variant === "filter"
          ? { top: 6, bottom: 6, left: 0, right: 0 }
          : undefined
      }
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        style.chip,
        variant === "filter" && style.filter,
        disabled && { opacity: 0.6 },
      ]}
    >
      <View
        style={[
          style.chipFace,
          variant === "plain" && style.plainFace,
          variant === "filter" && [
            style.filterFace,
            {
              minHeight: filterHeight,
              borderColor: outlinedFilter ? colors.outline : colors.surface,
            },
          ],
          variant === "outlined" && style.outlinedFace,
          selected && style.active,
        ]}
      >
        <Text
          figmaMetrics={variant === "filter"}
          style={[
            style.chipLabel,
            variant === "filter" && style.filterLabel,
            selected && { color: "#fff" },
          ]}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
}
/** Saves the response with its query so changing the URL-sized filter never renders a previous total. */
export function useRegisterTotals(
  manager: SessionManager,
  query: LedgerSummaryQuery | null,
  revision: number,
) {
  const key = JSON.stringify(query);
  const [response, setResponse] = useState<{
    manager: SessionManager;
    key: string;
    revision: number;
    data: LedgerSummary | null;
  } | null>(null);
  useEffect(() => {
    let live = true;
    const selection = JSON.parse(key) as LedgerSummaryQuery | null;
    if (selection)
      void manager.ledgerSummary(selection).then(
        (data) => {
          if (live) setResponse({ manager, key, revision, data });
        },
        () => {
          if (live) setResponse({ manager, key, revision, data: null });
        },
      );
    return () => {
      live = false;
    };
  }, [manager, key, revision]);
  return query &&
    response?.manager === manager &&
    response.key === key &&
    response.revision === revision
    ? response.data
    : undefined;
}
export function RegisterTotals({
  summary,
}: {
  summary: LedgerSummary | null | undefined;
}) {
  if (!summary)
    return (
      <Text style={common.secondary}>
        {summary === null
          ? "합계를 불러오지 못했어요. 새로고침해 주세요."
          : "합계 확인 중…"}
      </Text>
    );
  return (
    <View style={style.totals}>
      {(
        [
          ["수입", summary.totals.incomeKrw, style.income],
          ["지출", summary.totals.expenseKrw, style.expense],
          ["합계", summary.totals.netChangeKrw, style.value],
        ] as const
      ).map(([label, amount, color]) => (
        <View key={label} style={style.total}>
          <Text figmaMetrics style={style.totalLabel}>
            {label}
          </Text>
          <Text figmaMetrics style={[style.value, color]}>
            {formatLedgerKrw(amount)}
          </Text>
        </View>
      ))}
    </View>
  );
}
/** Both figures originate from complete server aggregates; never sum a visible page. */
export function RegisterDayHeading({
  day,
  summary,
  supported,
}: {
  day: string;
  summary: LedgerSummary | null | undefined;
  supported: boolean;
}) {
  const cash = dayCashflow(summary, day);
  return (
    <View style={style.dayHeading}>
      <Text figmaMetrics accessibilityRole="header" style={style.dayTitle}>
        {dateTitle(day, true)}
      </Text>
      {supported &&
        (cash ? (
          <View style={style.dayAmounts}>
            <Text
              figmaMetrics
              accessibilityLabel={"수입 " + formatLedgerKrw(cash.incomeKrw)}
              style={[style.dayValue, style.income]}
            >
              {cash.incomeKrw ? formatLedgerKrw(cash.incomeKrw, true) : "+0원"}
            </Text>
            <Text
              figmaMetrics
              accessibilityLabel={"지출 " + formatLedgerKrw(cash.expenseKrw)}
              style={[style.dayValue, style.expense]}
            >
              {cash.expenseKrw ? formatLedgerKrw(-cash.expenseKrw) : "−0원"}
            </Text>
          </View>
        ) : (
          <Text style={style.meta}>
            {cash === null ? "일 합계 조회 실패" : "일 합계 확인 중…"}
          </Text>
        ))}
    </View>
  );
}
export function RegisterPicker({
  title,
  options,
  selected,
  onSelect,
  onClose,
}: {
  title: string;
  options: { id: string; name: string }[];
  selected: readonly string[];
  onSelect(value: string[]): void;
  onClose(): void;
}) {
  return (
    <Modal transparent visible onRequestClose={onClose} animationType="fade">
      <View style={style.overlay}>
        <Pressable
          accessible={false}
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <SafeAreaView edges={["bottom"]} style={style.sheet}>
          <View style={style.sheetHeading}>
            <Text
              figmaMetrics
              accessibilityRole="header"
              style={style.sheetTitle}
            >
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="닫기"
              hitSlop={9}
              onPress={onClose}
            >
              <Image
                accessible={false}
                source={closeIcon}
                style={{ width: 30, height: 30 }}
              />
            </Pressable>
          </View>
          <Text figmaMetrics style={style.sheetDescription}>
            {title === "대분류 선택"
              ? "선택한 대분류에 속한 모든 소분류의 거래를 보여줘요."
              : "거래를 확인할 계좌를 선택하세요."}
          </Text>
          <ScrollView contentContainerStyle={{ gap: 4 }}>
            {[
              {
                id: "",
                name: title === "대분류 선택" ? "모든 분류" : "모든 계좌",
              },
              ...options,
            ].map(({ id, name }) => {
              const active = id ? selected.includes(id) : !selected.length;
              return (
                <Pressable
                  key={id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={style.choiceTouch}
                  onPress={() => onSelect(id ? [id] : [])}
                >
                  <View style={[style.choiceRow, active && style.choiceActive]}>
                    <Text
                      figmaMetrics
                      style={[style.choiceText, active && style.income]}
                    >
                      {name}
                    </Text>
                    {active && (
                      <Image
                        source={selectedIcon}
                        accessible={false}
                        style={{ width: 24, height: 24 }}
                      />
                    )}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
export function RegisterCalendar({
  anchor,
  scope,
  summary,
  day,
  onDay,
}: {
  anchor: string;
  scope: SearchFilters;
  summary: LedgerSummary | null | undefined;
  day: string | null;
  onDay(value: string): void;
}) {
  const buckets = new Map(summary?.buckets.map((b) => [b.key, b.totals]));
  const firstDay = new Date(anchor.slice(0, 7) + "-01T00:00:00Z");
  const gridStart = firstDay.getTime() - firstDay.getUTCDay() * 86_400_000;
  return (
    <View style={style.grid}>
      <View style={style.week}>
        {["일", "월", "화", "수", "목", "금", "토"].map((s, i) => (
          <Text
            figmaMetrics
            key={s}
            style={[
              style.weekday,
              i === 0 && style.sunday,
              i === 6 && style.income,
            ]}
          >
            {s}
          </Text>
        ))}
      </View>
      {calendarWeeks(anchor).map((week, i) => (
        <View style={style.week} key={i}>
          {week.map((cell, j) => {
            if (!cell)
              return (
                <View
                  key={j}
                  style={[style.dateCell, style.adjacent]}
                  importantForAccessibility="no-hide-descendants"
                  accessibilityElementsHidden
                >
                  <Text figmaMetrics style={style.adjacentNumber}>
                    {new Date(
                      gridStart + (i * 7 + j) * 86_400_000,
                    ).getUTCDate()}
                  </Text>
                </View>
              );
            const totals = buckets.get(cell),
              selected = cell === day,
              enabled = selectedCalendarDay(scope, cell);
            const short = (n: number) =>
              new Intl.NumberFormat("ko-KR", {
                notation: "compact",
                maximumFractionDigits: 2,
              }).format(n);
            return (
              <Pressable
                key={cell}
                style={[style.dateCell, selected && style.chosenDay]}
                disabled={!enabled}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled: !enabled }}
                accessibilityLabel={
                  dateTitle(cell, true) +
                  (totals
                    ? ` · 수입 ${formatLedgerKrw(totals.incomeKrw)}, 지출 ${formatLedgerKrw(totals.expenseKrw)}`
                    : "")
                }
                onPress={() => onDay(cell)}
              >
                <Text
                  figmaMetrics
                  style={[
                    style.number,
                    j === 0 && style.sunday,
                    j === 6 && style.income,
                    selected && j !== 0 && style.income,
                    !enabled && style.meta,
                  ]}
                >
                  {Number(cell.slice(-2))}
                </Text>
                <View style={style.dateAmounts}>
                  {totals?.incomeKrw ? (
                    <Text figmaMetrics style={[style.mini, style.income]}>
                      {short(totals.incomeKrw)}
                    </Text>
                  ) : null}
                  {totals?.expenseKrw ? (
                    <Text figmaMetrics style={[style.mini, style.expense]}>
                      {short(totals.expenseKrw)}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
const style = StyleSheet.create({
  chip: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: "center",
  },
  filter: { flex: 1, minWidth: 92, minHeight: 0 },
  chipFace: {
    minHeight: 32,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 5,
    backgroundColor: "#F2F4FA",
  },
  plainFace: { backgroundColor: "transparent", paddingHorizontal: 2 },
  filterFace: {
    backgroundColor: colors.background,
    borderRadius: 10,
    borderWidth: 1,
  },
  filterLabel: { fontSize: 15, lineHeight: 18, includeFontPadding: false },
  outlinedFace: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.outline,
    paddingHorizontal: 20,
  },
  active: { backgroundColor: colors.primary },
  chipLabel: { fontSize: 13, fontWeight: "500", color: colors.secondary },
  totals: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderColor: colors.outline,
  },
  total: { alignItems: "center", flex: 1, minWidth: 85, gap: 4 },
  totalLabel: {
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
    fontWeight: "500",
    color: colors.secondary,
  },
  meta: { fontSize: 13, color: colors.secondary },
  value: {
    fontSize: 16,
    lineHeight: 19,
    includeFontPadding: false,
    fontWeight: "700",
    color: colors.text,
    fontVariant: ["tabular-nums"],
  },
  income: { color: "#2844DA" },
  expense: { color: cashFlowInk.expenseKrw },
  sunday: { color: "#C34343" },
  dayHeading: {
    minHeight: 56,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderBottomColor: colors.outline,
    paddingHorizontal: 18,
  },
  dayTitle: {
    fontWeight: "700",
    color: colors.text,
    fontSize: 16,
    lineHeight: 19,
    includeFontPadding: false,
  },
  dayValue: {
    fontSize: 16,
    lineHeight: 19,
    includeFontPadding: false,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  dayAmounts: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  choiceTouch: { minHeight: 42, justifyContent: "center" },
  choiceRow: {
    minHeight: 42,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  choiceActive: { backgroundColor: colors.tint },
  choiceText: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
    fontWeight: "700",
  },
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(22,32,53,0.32)",
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 20,
    maxHeight: "75%",
    gap: 12,
  },
  sheetHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sheetTitle: {
    color: colors.text,
    fontSize: 24,
    lineHeight: 36,
    includeFontPadding: false,
    fontWeight: "700",
  },
  sheetDescription: {
    color: colors.secondary,
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
  },
  grid: {},
  week: { flexDirection: "row" },
  weekday: {
    flex: 1,
    textAlign: "center",
    textAlignVertical: "center",
    minHeight: 24,
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
    fontWeight: "500",
    color: colors.secondary,
  },
  dateCell: {
    flex: 1,
    minWidth: 0,
    minHeight: 72,
    alignItems: "center",
    paddingTop: 4,
    paddingBottom: 1,
    borderBottomWidth: 1,
    borderColor: colors.outline,
    gap: 0,
  },
  chosenDay: {
    backgroundColor: colors.tint,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  adjacent: { backgroundColor: colors.background },
  adjacentNumber: {
    color: colors.secondary,
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
    fontWeight: "500",
  },
  number: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
    fontWeight: "700",
  },
  dateAmounts: { marginTop: "auto", alignItems: "center" },
  mini: {
    fontSize: 13,
    lineHeight: 16,
    includeFontPadding: false,
    textAlign: "center",
  },
});
