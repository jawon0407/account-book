import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AppState,
  FlatList,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Text, usePreferenceScale } from "./app-typography";
import type { SessionManager, SessionState } from "../auth/session-manager";
import { ClientError, errorMessage } from "../api/client-error";
import {
  analysisPeriod,
  categoryDistribution,
  ledgerToday,
  type AnalysisMode,
  type FlowKind,
} from "../ledger/dashboard-analysis-model";
import { formatLedgerKrw } from "../ledger/ledger-summary-model";
import { cashFlowInk, colors, common } from "./theme";
import { AnalysisPie, sliceColor } from "./dashboard-analysis-pie";
import { pieDiameter, pieGutter } from "./dashboard-pie-dimensions";
import {
  AnalysisDisclosure,
  useDisclosureMotion,
} from "./dashboard-analysis-detail";
import { AnalysisPeriodSelector } from "./dashboard-analysis-period-selector";
import { BenefitsNotice } from "./dashboard-panels";
import { usePreparedTab } from "./use-prepared-tab";
import { TabLoadingFallback } from "./tab-loading-fallback";

type TabProps = { manager: SessionManager; zone: string };
const initialMode: AnalysisMode = "month";
const summaryGap = 12;
const highlightAction = { name: "highlight", label: "이 분류만 강조" };
const shareLabel = (ratio: number) =>
  ratio < 0.001 ? "0.1% 미만" : Number((ratio * 100).toFixed(1)) + "%";

/** Only render a ready owner. A different owner or zone discards every prior result/cursor synchronously. */
export function AnalysisTab({ manager, zone }: TabProps) {
  const session = useSyncExternalStore(manager.subscribe, manager.snapshot);
  if (session.status !== "ready") return null;
  return (
    <AnalysisPeriods
      key={session.userId + "|" + zone}
      manager={manager}
      zone={zone}
      snapshot={session}
    />
  );
}
function AnalysisPeriods({
  manager,
  zone,
  snapshot,
}: TabProps & { snapshot: SessionState }) {
  const [anchor, setAnchor] = useState(() => ledgerToday(zone));
  const [mode, setMode] = useState<AnalysisMode>(initialMode);
  const [offset, setOffset] = useState(0);
  const [kind, setKind] = useState<FlowKind>("expense");
  useEffect(() => {
    const refresh = () => setAnchor(ledgerToday(zone));
    const subscription = AppState.addEventListener("change", (s) => {
      if (s === "active") refresh();
    });
    const timer = setInterval(refresh, 60_000);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [zone]);
  const period = useMemo(
    () => analysisPeriod(anchor, mode, offset),
    [anchor, mode, offset],
  );
  return (
    <AnalysisContent
      key={period.from + "|" + period.to}
      manager={manager}
      snapshot={snapshot}
      zone={zone}
      period={period}
      kind={kind}
      controls={
        <>
          <AnalysisPeriodSelector
            mode={mode}
            label={period.label}
            onStep={(step) => setOffset((value) => value + step)}
            onSelect={(next) => {
              setMode(next);
              setOffset(0);
            }}
          />
          <View style={s.options}>
            <Chip
              text="수입"
              accent={cashFlowInk.incomeKrw}
              selected={kind === "income"}
              action={() => setKind("income")}
            />
            <Chip
              text="지출"
              accent={cashFlowInk.expenseKrw}
              selected={kind === "expense"}
              action={() => setKind("expense")}
            />
          </View>
        </>
      }
    />
  );
}
function Chip({
  text,
  accent,
  selected,
  action,
}: {
  text: string;
  accent: string;
  selected: boolean;
  action: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={action}
      style={s.controlTarget}
    >
      <View
        style={[
          s.chip,
          selected && { backgroundColor: accent, borderWidth: 0 },
        ]}
      >
        <Text figmaMetrics style={[s.controlLabel, selected && s.light]}>
          {text}
        </Text>
      </View>
    </Pressable>
  );
}
function AnalysisContent({
  manager,
  snapshot,
  zone,
  period,
  kind,
  controls,
}: {
  manager: SessionManager;
  snapshot: SessionState;
  zone: string;
  period: ReturnType<typeof analysisPeriod>;
  kind: FlowKind;
  controls: React.ReactNode;
}) {
  const [opened, setOpened] = useState<{ id: string; kind: FlowKind } | null>(
    null,
  );
  // Hide the old detail immediately (the kind guard below) and also forget it
  // so switching back does not restore its cursor or issue another request.
  const [picked, setPicked] = useState<{ id: string; kind: FlowKind } | null>(
    null,
  );
  useEffect(() => {
    setOpened(null);
    setPicked(null);
  }, [kind]);
  const { width, fontScale: systemScale } = useWindowDimensions();
  const fontScale = systemScale * usePreferenceScale();
  const narrow =
    Math.min(width, 640) - 70 < pieDiameter + summaryGap + 128 * fontScale;
  const compactLegend = Math.min(width, 640) - 70 < 230 * fontScale;
  const { from, to } = period;
  const load = useCallback(async () => {
    const [summary, categories] = await Promise.all([
      manager.ledgerSummary({ from, to, groupBy: "category" }),
      manager.categories(true),
    ]);
    if (summary.groupBy !== "category")
      throw new ClientError("INVALID_RESPONSE");
    return { summary, categories: categories.items };
  }, [manager, from, to]);
  const { state: result, retry } = usePreparedTab(
    snapshot,
    `analysis:${zone}:${from}:${to}`,
    load,
  );
  const ready = result.status === "ready" ? result.value : null;
  const rows = useMemo(
    () =>
      ready ? categoryDistribution(ready.summary, ready.categories, kind) : [],
    [ready, kind],
  );
  const expanded = opened?.kind === kind ? opened.id : null;
  const ratios = useMemo(() => rows.map((row) => row.ratio), [rows]);
  const pickedIndex =
    picked?.kind === kind ? rows.findIndex((row) => row.key === picked.id) : -1;
  const selectedIndex = Math.max(0, pickedIndex);
  const highlighted = rows[selectedIndex];
  function selectCategory(index: number) {
    const row = rows[index];
    if (row)
      setPicked((prev) =>
        prev?.kind === kind && prev.id === row.key
          ? prev
          : { kind, id: row.key },
      );
  }
  const animate = useDisclosureMotion();
  const flow = kind === "expense" ? "지출" : "수입";
  if (result.status === "loading") return <TabLoadingFallback />;
  return (
    <FlatList
      style={s.screen}
      contentContainerStyle={s.page}
      data={rows}
      keyExtractor={(item) => kind + ":" + item.key}
      extraData={{ expanded, selectedIndex }}
      ListHeaderComponent={
        <>
          <View style={s.heading}>
            <Text figmaMetrics accessibilityRole="header" style={s.h1}>
              소비 분석
            </Text>
            <Text figmaMetrics style={s.description}>
              현금흐름 기준 · 이체와 환불도 해당 방향에 포함해요.
            </Text>
          </View>
          <View style={[s.card, s.cardHead, !rows.length && s.roundEnd]}>
            {controls}
            {result.status === "error" && (
              <>
                <Text accessibilityRole="alert" style={common.error}>
                  {errorMessage(result.cause)}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={retry}
                  style={s.navButton}
                >
                  <Text style={common.link}>분석 다시 조회</Text>
                </Pressable>
              </>
            )}
            {result.status === "ready" && (
              <>
                <View
                  style={[
                    s.summaryRow,
                    narrow ? s.stacked : !!rows.length && s.chartRoom,
                  ]}
                >
                  <View
                    style={[
                      s.summaryText,
                      narrow
                        ? s.summaryTextStacked
                        : !!rows.length && s.summaryTextRoom,
                    ]}
                  >
                    <Text figmaMetrics style={s.summaryLabel}>
                      전체 {flow}
                    </Text>
                    <Text figmaMetrics style={s.total}>
                      {formatLedgerKrw(
                        result.value.summary.totals[
                          kind === "expense" ? "expenseKrw" : "incomeKrw"
                        ],
                      )}
                    </Text>
                    {highlighted && (
                      <>
                        <Text
                          figmaMetrics
                          style={[s.summaryLabel, s.largestLabel]}
                        >
                          {pickedIndex < 0 ? "가장 큰 분류" : "선택한 분류"}
                        </Text>
                        <Text
                          figmaMetrics
                          accessibilityLiveRegion="polite"
                          style={s.largest}
                        >
                          {highlighted.label} · {shareLabel(highlighted.ratio)}
                        </Text>
                      </>
                    )}
                  </View>
                  {!!rows.length && (
                    <AnalysisPie
                      ratios={ratios}
                      selectedIndex={selectedIndex}
                      onSelect={selectCategory}
                      animate={animate}
                    />
                  )}
                </View>
                {rows.length ? (
                  <>
                    <View style={s.legendHead}>
                      <Text
                        figmaMetrics
                        accessibilityRole="header"
                        style={s.legendTitle}
                      >
                        분류별 내역
                      </Text>
                      <Text figmaMetrics style={s.categoryCount}>
                        {rows.length}개 분류
                      </Text>
                    </View>
                  </>
                ) : (
                  <Text style={s.message}>
                    이 기간에 기록된 {flow} 내역이 없어요.
                  </Text>
                )}
              </>
            )}
          </View>
        </>
      }
      renderItem={({ item, index }) => {
        const open = expanded === item.key;
        const pct = shareLabel(item.ratio);
        return (
          <View style={[s.card, index === rows.length - 1 && s.roundEnd]}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{
                expanded: open,
                selected: index === selectedIndex,
              }}
              accessibilityActions={[highlightAction]}
              onAccessibilityAction={({ nativeEvent }) => {
                if (nativeEvent.actionName === highlightAction.name)
                  selectCategory(index);
              }}
              accessibilityLabel={[
                item.label,
                formatLedgerKrw(item.amount),
                pct,
                "거래 내역",
              ].join(", ")}
              onPress={() => {
                selectCategory(index);
                setOpened((prev) =>
                  prev?.kind === kind && prev.id === item.key
                    ? null
                    : { id: item.key, kind },
                );
              }}
              style={s.legendRow}
            >
              <View style={[s.dot, { backgroundColor: sliceColor(index) }]} />
              <View style={[s.legendValues, compactLegend && s.stackedValues]}>
                <Text
                  figmaMetrics
                  style={[s.name, compactLegend && s.largeName]}
                >
                  {item.label}
                </Text>
                <View style={[s.figures, compactLegend && s.largeFigures]}>
                  <Text figmaMetrics style={s.percentage}>
                    {pct}
                  </Text>
                  <Text
                    figmaMetrics
                    style={[s.amount, !compactLegend && s.amountColumn]}
                  >
                    {formatLedgerKrw(item.amount)}
                  </Text>
                </View>
              </View>
            </Pressable>
            <AnalysisDisclosure
              open={open}
              animate={animate === true}
              manager={manager}
              from={from}
              to={to}
              kind={kind}
              category={item.key}
            />
          </View>
        );
      }}
      ListFooterComponent={
        <View style={s.noticeSection}>
          <BenefitsNotice title="내 소비에 맞는 혜택" />
        </View>
      }
    />
  );
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  page: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    paddingHorizontal: 18,
    paddingTop: 28,
    paddingBottom: 42,
  },
  heading: { gap: 8, marginBottom: 16 },
  h1: {
    color: colors.text,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: "700",
    includeFontPadding: false,
  },
  description: {
    color: colors.secondary,
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
  },
  card: {
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.outline,
  },
  cardHead: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 1,
    paddingTop: 16,
    paddingBottom: 0,
    gap: 16,
  },
  roundEnd: {
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    borderBottomWidth: 1,
    paddingBottom: 16,
  },
  navButton: {
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 6,
    justifyContent: "center",
    alignItems: "center",
  },
  // The native hit rectangles occupy the surrounding visual spacing.
  options: {
    flexDirection: "row",
    columnGap: 8,
    flexWrap: "wrap",
    marginVertical: -8,
  },
  controlTarget: { minWidth: 48, minHeight: 48, justifyContent: "center" },
  chip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: 16,
    paddingHorizontal: 20,
    minHeight: 32,
    justifyContent: "center",
    alignItems: "center",
  },
  light: { color: colors.surface },
  controlLabel: {
    color: colors.secondary,
    fontSize: 15,
    lineHeight: 18,
    fontWeight: "500",
    includeFontPadding: false,
  },
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: summaryGap,
  },
  // The touch canvas extends into existing card padding and inter-section gaps.
  // This keeps the disk center, label column, and following list stationary.
  chartRoom: {
    marginRight: -pieGutter,
    marginVertical: -pieGutter,
    gap: summaryGap - pieGutter,
  },
  summaryTextRoom: { paddingVertical: pieGutter },
  stacked: { flexDirection: "column", alignItems: "flex-start" },
  summaryText: { flex: 1, minWidth: 0, gap: 4 },
  summaryTextStacked: { flex: 0, alignSelf: "stretch" },
  summaryLabel: {
    color: colors.secondary,
    fontSize: 18,
    lineHeight: 27,
    fontWeight: "400",
    includeFontPadding: false,
  },
  // 4dp column gap + 6dp spacer + 4dp column gap between the two groups.
  largestLabel: { marginTop: 10 },
  largest: {
    color: colors.primary,
    fontSize: 19,
    lineHeight: 23,
    fontWeight: "700",
    includeFontPadding: false,
  },
  legendHead: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingTop: 24,
    paddingBottom: 16,
  },
  legendTitle: {
    color: colors.text,
    fontSize: 17,
    lineHeight: 20,
    fontWeight: "500",
    includeFontPadding: false,
  },
  categoryCount: {
    color: colors.secondary,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: "400",
    includeFontPadding: false,
  },
  noticeSection: { marginTop: 16 },
  total: {
    fontSize: 26,
    lineHeight: 31,
    includeFontPadding: false,
    fontWeight: "700",
    color: colors.text,
    fontVariant: ["tabular-nums"],
  },
  message: { ...common.secondary, paddingVertical: 16 },
  small: {
    color: colors.secondary,
    fontSize: 15,
    lineHeight: 18,
    fontWeight: "500",
    includeFontPadding: false,
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  name: {
    flex: 1,
    color: colors.text,
    fontWeight: "500",
    lineHeight: 19,
    includeFontPadding: false,
    minWidth: 0,
    fontSize: 16,
  },
  largeName: { flex: 0, alignSelf: "stretch" },
  legendValues: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  stackedValues: { alignItems: "flex-start", flexDirection: "column" },
  figures: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  largeFigures: {
    alignSelf: "stretch",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  percentage: {
    ...common.secondary,
    fontSize: 15,
    lineHeight: 18,
    fontWeight: "500",
    includeFontPadding: false,
    fontVariant: ["tabular-nums"],
  },
  amountColumn: { minWidth: 88, maxWidth: 150, textAlign: "right" },
  amount: {
    color: colors.text,
    flexShrink: 1,
    fontWeight: "500",
    fontSize: 16,
    lineHeight: 19,
    includeFontPadding: false,
    fontVariant: ["tabular-nums"],
  },
});
