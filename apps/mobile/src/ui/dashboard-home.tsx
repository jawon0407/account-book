import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { AppState, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-typography";
import type { LedgerSummary, Transaction } from "@account-book/contracts";
import { errorMessage } from "../api/client-error";
import type { SessionManager } from "../auth/session-manager";
import { formatLedgerKrw } from "../ledger/ledger-summary-model";
import { comparisonDates, type Metric } from "./dashboard-home-model";
import {
  BenefitsNotice,
  Initial, resolveAvatar,
  ink,
  LinkButton,
  panelStyles as s,
  Screen,
} from "./dashboard-panels";
import { MonthBars } from "./dashboard-month-bars";
import { transactionLabel } from "./ledger-presentation";
import { cashFlowInk } from "./theme";

import { preparedTabsFor } from "../ledger/prepared-tab-store";
import { TabLoadingFallback } from "./tab-loading-fallback";
import { usePreparedTab } from "./use-prepared-tab";

type Props = { manager: SessionManager; zone: string; onLedger: () => void };
type Data = {
  current: LedgerSummary;
  previous: LedgerSummary;
  recent: Transaction[];
  nickname: string | null;
  customAvatar: boolean;
  photoUri: string | null;
  categories: Map<string, string>;
};
const money = formatLedgerKrw;
const month = (iso: string) => Number(iso.slice(5, 7)) + "월";

function Amount({ formatted, color }: { formatted: string; color: string }) {
  // Formatters include the won unit: keep the sign with the number, not the unit.
  return (
    <Text figmaMetrics style={hs.amount}>
      <Text style={{ color }}>{formatted.slice(0, -1)}</Text>원
    </Text>
  );
}

export function HomeTab(props: Props) {
  const session = useSyncExternalStore(
    props.manager.subscribe,
    props.manager.snapshot,
  );
  return session.status === "ready" ? (
    <HomeSession
      key={session.userId + ":" + props.zone}
      {...props}
      userId={session.userId}
    />
  ) : null;
}
function HomeSession({
  manager,
  zone,
  onLedger,
  userId,
}: Props & { userId: string }) {
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => {
    const update = () => setNow(new Date().toISOString());
    const handle = setInterval(update, 60_000);
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") update();
    });
    return () => {
      clearInterval(handle);
      app.remove();
    };
  }, []);
  const dates = comparisonDates(zone, now);
  return (
    <MonthHome
      key={dates.current.from}
      manager={manager}
      userId={userId}
      zone={zone}
      dates={dates}
      onLedger={onLedger}
    />
  );
}
function MonthHome({
  manager,
  userId,
  dates,
  zone,
  onLedger,
}: {
  manager: SessionManager;
  userId: string;
  zone: string;
  dates: ReturnType<typeof comparisonDates>;
  onLedger: () => void;
}) {
  const [metric, setMetric] = useState<Metric>("expenseKrw");
  const { from, to } = dates.current,
    prevFrom = dates.previous.from,
    prevTo = dates.previous.to;
  const snapshot = manager.snapshot();
  const load = useCallback(async (): Promise<Data> => {
    const store = preparedTabsFor(snapshot);
    const [current, previous, page, profile, categories, photoUri] = await Promise.all([
      manager.ledgerSummary({ from, to, groupBy: "none" }),
      manager.ledgerSummary({ from: prevFrom, to: prevTo, groupBy: "none" }),
      manager.transactions(undefined, { from, to }),
      store.load("profile", () => manager.profile()),
      manager.categories(true),
      store.load("avatar", () => resolveAvatar(userId)),
    ]);
    if (current.groupBy !== "none" || previous.groupBy !== "none") throw new Error("Invalid monthly summary");
    return { current, previous, recent: page.items.slice(0, 3), nickname: profile.nickname,
      customAvatar: !!profile.avatarObjectKey, categories: new Map(categories.items.map(c => [c.id, c.name])), photoUri };
  }, [snapshot, manager, userId, from, to, prevFrom, prevTo]);
  const { state, retry } = usePreparedTab(snapshot, ["home", zone, from, to, prevFrom, prevTo, dates.today].join(":"), load);
  if (state.status === "loading") return <TabLoadingFallback />;
  if (state.status === "error") return <Screen><Text accessibilityRole="alert" style={s.error}>{errorMessage(state.cause)}</Text><LinkButton label="다시 조회" onPress={retry} /></Screen>;
  const data = state.value;
  const name = data?.nickname?.trim();
  const thisMonth = month(from),
    lastMonth = month(prevFrom);
  const total = data?.current.totals[metric] ?? 0,
    old = data?.previous.totals[metric] ?? 0;
  const income = metric === "incomeKrw";
  const heading = [hs.heading, income && hs.incomeHeading];
  return (
    <Screen spacing={32} topPadding={28} bottomPadding={42}>
      <View style={[s.row, { gap: 8, alignItems: "flex-start" }]}>
        <View style={{ flex: 1, gap: 8 }}>
          <Text figmaMetrics accessibilityRole="header" style={hs.greeting}>
            {name ? name + "님, 반가워요" : "반가워요"}
          </Text>
          <Text figmaMetrics style={hs.subtitle}>
            {name
              ? `${name}님의 돈 흐름을 확인해 보세요.`
              : "이번 달 돈의 흐름을 확인해 보세요."}
          </Text>
        </View>
        <Initial
          size={70}
          photoUri={data.photoUri}
          name={name ?? ""}
          hasCustomAvatar={data?.customAvatar ?? false}
        />
      </View>
      <View style={hs.section}>
        <Text figmaMetrics accessibilityRole="header" style={heading}>
          {thisMonth} 한눈에 보기
        </Text>
        {data && (
          <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
            {(["incomeKrw", "expenseKrw"] as const).map((key) => (
              <View key={key} style={[s.lineCard, hs.totalCard]}>
                <Text figmaMetrics style={hs.totalLabel}>
                  {key === "incomeKrw" ? "수입" : "지출"}
                </Text>
                <Amount
                  formatted={money(data.current.totals[key])}
                  color={cashFlowInk[key]}
                />
              </View>
            ))}
          </View>
        )}
      </View>
      {data && (
        <>
          <View style={hs.section}>
            <Text figmaMetrics accessibilityRole="header" style={heading}>
              전월과 비교
            </Text>
            <View style={[s.lineCard, hs.chartCard, income && { gap: 16 }]}>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "flex-end",
                  alignItems: "center",
                  minHeight: 48,
                  marginVertical: income ? -8.5 : -8,
                  gap: 8,
                }}
              >
                {(["incomeKrw", "expenseKrw"] as const).map((key) => (
                  <Pressable
                    key={key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: key === metric }}
                    style={hs.metricTarget}
                    onPress={() => setMetric(key)}
                  >
                    <View
                      style={[
                        hs.metric,
                        key === metric
                          ? { backgroundColor: cashFlowInk[key] }
                          : hs.inactiveMetric,
                      ]}
                    >
                      <Text
                        figmaMetrics
                        style={[
                          hs.metricText,
                          income && hs.incomeMetricText,
                          { color: key === metric ? ink.paper : ink.muted },
                        ]}
                      >
                        {key === "incomeKrw" ? "수입" : "지출"}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </View>
              <MonthBars
                previous={old}
                current={total}
                lastMonth={lastMonth}
                month={thisMonth}
                metric={metric}
              />
            </View>
          </View>
          <View style={hs.section}>
            <View
              style={[
                s.row,
                { minHeight: 48, marginVertical: income ? -6 : -7.5 },
              ]}
            >
              <Text figmaMetrics accessibilityRole="header" style={heading}>
                최근 거래
              </Text>
              <Pressable
                accessibilityRole="button"
                style={hs.metricTarget}
                onPress={onLedger}
              >
                <Text figmaMetrics style={[hs.all, income && hs.incomeAll]}>
                  전체 보기
                </Text>
              </Pressable>
            </View>
            <View style={[s.lineCard, hs.recentCard]}>
              {!data.recent.length && (
                <Text style={s.muted}>이번 달에 기록한 거래가 없어요.</Text>
              )}
              {data.recent.map((tx) => {
                const line = transactionLabel(tx);
                const cat = tx.categoryId
                  ? data.categories.get(tx.categoryId)
                  : undefined;
                const detail = cat
                  ? line.detail.replace(/(수입|지출)$/, () => cat)
                  : line.detail;
                const symbol =
                  cat &&
                  (
                    {
                      식비: "🍚",
                      교통: "🚌",
                      "교통/차량": "🚌",
                      장보기: "🛒",
                      "마트/편의점": "🛒",
                      주거: "🏠",
                      문화: "🎟",
                    } as Record<string, string>
                  )[cat];
                return (
                  <View
                    key={tx.id}
                    style={[s.row, { flexWrap: "wrap", gap: 12 }]}
                  >
                    <Text
                      figmaMetrics
                      accessible={false}
                      importantForAccessibility="no"
                      style={{
                        minWidth: 20,
                        fontSize: 17,
                        lineHeight: 32,
                        includeFontPadding: false,
                      }}
                    >
                      {symbol ||
                        (tx.kind === "income"
                          ? "💰"
                          : tx.kind === "expense"
                            ? "🧾"
                            : "↔")}
                    </Text>
                    <View style={{ flexGrow: 1, flexBasis: 128, gap: 4 }}>
                      <Text figmaMetrics style={hs.txName}>
                        {tx.counterpartyName || tx.memo?.trim() || line.title}
                      </Text>
                      <Text
                        figmaMetrics
                        accessibilityLabel={detail}
                        style={[
                          hs.txDetail,
                          income && tx.kind === "expense" && { lineHeight: 21 },
                        ]}
                      >
                        {detail.replace(/^\d{4}-(\d{2})-(\d{2})/, "$1.$2")}
                      </Text>
                    </View>
                    <Amount
                      formatted={line.amount}
                      color={
                        tx.kind === "income"
                          ? cashFlowInk.incomeKrw
                          : tx.kind === "expense"
                            ? cashFlowInk.expenseKrw
                            : ink.text
                      }
                    />
                  </View>
                );
              })}
            </View>
          </View>
        </>
      )}
      <BenefitsNotice title="혜택 소식" variant="home" />
    </Screen>
  );
}

const hs = StyleSheet.create({
  section: { gap: 16 },
  greeting: {
    color: ink.text,
    fontSize: 32,
    lineHeight: 48,
    includeFontPadding: false,
    fontWeight: "700",
  },
  heading: {
    color: ink.text,
    fontSize: 22,
    lineHeight: 33,
    includeFontPadding: false,
    fontWeight: "700",
  },
  incomeHeading: { fontSize: 24, lineHeight: 36 },
  subtitle: {
    fontSize: 16,
    lineHeight: 24,
    includeFontPadding: false,
    color: ink.muted,
  },
  totalCard: {
    flexGrow: 1,
    flexBasis: 132,
    padding: 12,
    borderRadius: 8,
    gap: 4,
  },
  totalLabel: {
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
    color: ink.text,
  },
  amount: {
    fontSize: 18,
    lineHeight: 22,
    includeFontPadding: false,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    color: ink.text,
  },
  chartCard: { padding: 16, paddingBottom: 20, gap: 20 },
  metric: {
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 47,
  },
  metricTarget: {
    minWidth: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  inactiveMetric: {
    backgroundColor: ink.paper,
    borderWidth: 1,
    borderColor: ink.border,
  },
  metricText: {
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
    fontWeight: "400",
  },
  incomeMetricText: { fontSize: 14, lineHeight: 17, fontWeight: "500" },
  all: {
    color: ink.muted,
    fontSize: 14,
    lineHeight: 21,
    includeFontPadding: false,
    fontWeight: "500",
  },
  incomeAll: { fontSize: 15, lineHeight: 18, fontWeight: "400" },
  recentCard: { padding: 16, gap: 16 },
  txName: {
    color: ink.text,
    fontSize: 16,
    lineHeight: 19,
    includeFontPadding: false,
    fontWeight: "500",
  },
  txDetail: {
    color: "#777777",
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
  },
});
