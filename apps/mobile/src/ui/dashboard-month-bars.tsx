import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Text, usePreferenceScale } from "./app-typography";
import { formatLedgerKrw as money } from "../ledger/ledger-summary-model";
import { monthBarComparison, type Metric } from "./dashboard-home-model";
import { cashFlowInk } from "./theme";
import { ink } from "./dashboard-panels";

function axis(n: number) {
  for (const [unit, label] of [
    [1e12, "조"],
    [1e8, "억"],
    [1e4, "만"],
  ] as const) {
    if (n >= unit && Number.isInteger((2 * n) / unit))
      return (n / unit).toLocaleString("ko-KR") + label;
  }
  return money(n);
}
function Bar({
  target,
  color,
  motion,
  width,
}: {
  target: number;
  color: string;
  motion: boolean;
  width: number;
}) {
  const height = useRef(new Animated.Value(target)).current;
  useEffect(() => {
    if (!motion) {
      height.setValue(target);
      return;
    }
    const animation = Animated.timing(height, {
      toValue: target,
      duration: 300,
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [height, target, motion]);
  return (
    <Animated.View
      style={{ height, width, maxWidth: "75%", backgroundColor: color }}
    />
  );
}

export function MonthBars({
  current,
  previous,
  month,
  lastMonth,
  metric,
}: {
  current: number;
  previous: number;
  month: string;
  lastMonth: string;
  metric: Metric;
}) {
  const { currentRatio, previousRatio, delta, changePercent, ceiling } =
    monthBarComparison(previous, current);
  const [motion, setMotion] = useState(false);
  useEffect(() => {
    let live = true;
    let changed = false;
    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (reduced) => {
        changed = true;
        setMotion(!reduced);
      },
    );
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (live && !changed) setMotion(!reduced);
      })
      .catch(() => {});
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  const textScale = Math.max(
    1,
    useWindowDimensions().fontScale * usePreferenceScale(),
  );
  // Bars, rules and axis labels share a zero line; wrapped values can add headroom above it.
  const plotHeight = Math.round(94 * Math.max(1, textScale / 1.3));
  const axisWidth = {
    width: Math.ceil(40 * textScale),
    maxWidth: "32%" as const,
  };
  const ticks = [ceiling, Math.round(ceiling / 2), 0];
  const accent = cashFlowInk[metric];
  const income = metric === "incomeKrw";
  const lanes = [s.tracks, !income && s.expenseTracks];
  const summaryText = [s.caption, income && s.incomeLeading];
  const kind = metric === "expenseKrw" ? "지출" : "수입";
  const bars = [
    {
      month: lastMonth,
      amount: previous,
      ratio: previousRatio,
      color: "#98A4C8",
    },
    { month, amount: current, ratio: currentRatio, color: accent },
  ];
  const difference = money(Math.abs(delta)).slice(0, -1);
  const suffix =
    kind === "지출"
      ? delta > 0
        ? "원 더 썼어요"
        : "원 덜 썼어요"
      : delta > 0
        ? "원 더 들어왔어요"
        : "원 덜 들어왔어요";
  const comparison =
    delta === 0
      ? "지난달과 " + kind + "이 같아요"
      : "지난달보다 " + difference + suffix;
  return (
    <View
      style={{ gap: income ? 16 : 20 }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={
        kind +
        ". " +
        lastMonth +
        " " +
        money(previous) +
        ", " +
        month +
        " " +
        money(current) +
        ". " +
        comparison +
        (changePercent === null
          ? ""
          : ", 전월 대비 " + changePercent + "퍼센트")
      }
    >
      <View style={s.summary}>
        <Text figmaMetrics style={summaryText}>
          {delta === 0 ? (
            comparison
          ) : (
            <>
              지난달보다{" "}
              <Text style={{ color: accent, fontWeight: "700" }}>
                {difference}
              </Text>
              {suffix}
            </>
          )}
        </Text>
        {changePercent !== null && (
          <Text
            figmaMetrics
            style={[s.rate, income && s.incomeLeading, { color: accent }]}
          >
            {delta < 0 ? "▼ " : delta > 0 ? "▲ " : ""}
            {Math.abs(changePercent)}%
          </Text>
        )}
      </View>
      <View style={s.chart}>
        <View style={[s.plotRow, { minHeight: plotHeight + 16 }]}>
          <View style={axisWidth}>
            {ticks.map((n, i) => (
              <View
                key={i}
                style={[
                  s.tickAnchor,
                  {
                    height: plotHeight / 2,
                    bottom: (plotHeight * (2 - i)) / 2 - plotHeight / 4,
                  },
                ]}
              >
                <Text figmaMetrics style={s.tick}>
                  {axis(n)}
                </Text>
              </View>
            ))}
          </View>
          <View style={s.rail}>
            <View style={[s.grid, { height: plotHeight }]} pointerEvents="none">
              {ticks.map((_, i) => (
                <View key={i} style={[s.rule, i === 0 && { opacity: 0 }]} />
              ))}
            </View>
            <View style={lanes}>
              {bars.map((bar, i) => (
                <View key={i} style={s.column}>
                  <Text
                    figmaMetrics
                    style={[
                      s.value,
                      i === 1 && income && s.incomeValue,
                      {
                        color: i ? accent : ink.muted,
                        fontWeight: i ? "700" : "400",
                      },
                    ]}
                  >
                    {money(bar.amount)}
                  </Text>
                  <Bar
                    width={income ? 48 : 50}
                    target={bar.ratio * plotHeight}
                    color={bar.color}
                    motion={motion}
                  />
                </View>
              ))}
            </View>
          </View>
        </View>
        <View style={s.monthRow}>
          <View style={axisWidth} />
          <View style={s.rail}>
            <View style={lanes}>
              {bars.map((bar, i) => (
                <Text
                  figmaMetrics
                  key={i}
                  style={[
                    s.monthLabel,
                    {
                      color: i ? accent : ink.muted,
                      fontWeight: i ? "700" : "500",
                    },
                  ]}
                >
                  {bar.month}
                </Text>
              ))}
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  summary: {
    flexDirection: "row",
    alignItems: "flex-start",
    flexWrap: "wrap",
    columnGap: 32,
    rowGap: 8,
  },
  caption: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "50%",
    color: "#333333",
    fontWeight: "700",
    fontSize: 16,
    lineHeight: 19,
    includeFontPadding: false,
  },
  rate: {
    color: ink.blue,
    fontSize: 16,
    lineHeight: 19,
    includeFontPadding: false,
    fontWeight: "700",
    textAlign: "right",
    minWidth: 60,
    flexShrink: 1,
  },
  incomeLeading: { lineHeight: 24 },
  chart: { minHeight: 140, marginRight: 4, paddingBottom: 3 },
  plotRow: { flexDirection: "row", alignItems: "stretch" },
  tickAnchor: {
    position: "absolute",
    left: 0,
    right: 2,
    justifyContent: "center",
  },
  rail: { flex: 1, minWidth: 0, justifyContent: "flex-end" },
  // At 312 dp the rail spans x=40..312. The two month lanes center at x=116 and x=234.
  tracks: { flexDirection: "row", paddingLeft: "6.25%", paddingRight: "7%" },
  expenseTracks: { paddingLeft: "4.78%", paddingRight: "7%" },
  column: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 5,
  },
  monthRow: { flexDirection: "row", marginTop: 10 },
  value: {
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
    fontWeight: "700",
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  incomeValue: { fontSize: 14, lineHeight: 17 },
  tick: {
    fontSize: 13,
    lineHeight: 16,
    includeFontPadding: false,
    color: ink.muted,
    textAlign: "left",
  },
  monthLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
    color: ink.text,
    textAlign: "center",
  },
  grid: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: "space-between",
  },
  rule: {
    borderBottomWidth: 1,
    borderColor: ink.border,
  },
});
