import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { Text, usePreferenceScale } from "./app-typography";
import type {
  Transaction,
  TransactionListQuery,
} from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import { errorMessage } from "../api/client-error";
import {
  detailQueries,
  type FlowKind,
} from "../ledger/dashboard-analysis-model";
import { transactionLabel } from "./ledger-presentation";
import { formatLedgerKrw } from "../ledger/ledger-summary-model";
import { colors, common } from "./theme";

type Page = { items: Transaction[]; nextCursor: string | null };
type PageResult =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; page: Page };
type Props = {
  manager: SessionManager;
  query: TransactionListQuery;
  active: boolean;
};
const timing = (open: boolean) => ({
  duration: open ? 240 : 190,
  easing: Easing.out(Easing.cubic),
  isInteraction: false,
});

/** Subscribe once per tab; until the OS preference is known, do not animate. */
export function useDisclosureMotion() {
  const [animate, setAnimate] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true,
      changed = false;
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      (reduced) => {
        changed = true;
        if (current) setAnimate(!reduced);
      },
    );
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (current && !changed) setAnimate(!reduced);
      })
      .catch(() => {
        if (current && !changed) setAnimate(false);
      });
    return () => {
      current = false;
      subscription.remove();
    };
  }, []);
  return animate;
}

/** The clipped viewport can reverse mid-flight; only the intrinsic body owns measurement. */
export function AnalysisDisclosure({
  open,
  animate,
  manager,
  category,
  kind,
  from,
  to,
}: {
  open: boolean;
  animate: boolean;
  manager: SessionManager;
  category: string;
  kind: FlowKind;
  from: string;
  to: string;
}) {
  const [height] = useState(() => new Animated.Value(0));
  const [natural, setNatural] = useState(0);
  const [retained, setRetained] = useState(false);
  const mounted = open || (animate && retained);
  const measure = useCallback((event: LayoutChangeEvent) => {
    setNatural(event.nativeEvent.layout.height);
  }, []);
  const queries = useMemo(
    () => detailQueries({ from, to }, category, kind),
    [from, to, category, kind],
  );
  useLayoutEffect(() => {
    if (open) setRetained(true);
    if (!mounted || !animate || !natural) {
      height.setValue(open ? natural : 0);
      if (!open) setRetained(false);
      if (!mounted && natural) setNatural(0);
      return;
    }
    const animation = Animated.timing(height, {
      toValue: open ? natural : 0,
      ...timing(open),
      // The layout height must also move the following FlatList rows.
      useNativeDriver: false,
    });
    let current = true;
    animation.start(({ finished }) => {
      if (current && finished && !open) setRetained(false);
    });
    return () => {
      current = false;
      animation.stop();
    };
  }, [animate, height, mounted, natural, open]);
  if (!mounted) return null;
  return (
    <Animated.View
      pointerEvents={open ? "auto" : "none"}
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      style={
        animate
          ? {
              overflow: "hidden",
              height,
              opacity: height.interpolate({
                inputRange: [0, 32],
                outputRange: [0, 1],
                extrapolate: "clamp",
              }),
            }
          : undefined
      }
    >
      <View
        onLayout={measure}
        style={[styles.drill, animate && styles.measure]}
      >
        {queries.map((query) => (
          <AnalysisDetail
            key={query.type}
            manager={manager}
            query={query}
            active={open}
          />
        ))}
      </View>
    </Animated.View>
  );
}

/** Each server cursor is scoped to one period, exact category, and transaction kind. */
export function AnalysisDetail(props: Props) {
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  return (
    <DetailPage
      {...props}
      key={cursor ?? "start"}
      cursor={cursor}
      onNext={(next) => setCursors((c) => [...c, next])}
      onPrevious={() => setCursors((c) => c.slice(0, -1))}
    />
  );
}
function DetailPage({
  manager,
  query,
  active: visible,
  cursor,
  onNext,
  onPrevious,
}: Props & {
  cursor: string | undefined;
  onNext: (cursor: string) => void;
  onPrevious: () => void;
}) {
  const [result, setResult] = useState<PageResult>({ status: "loading" });
  const [attempt, retry] = useState(0);
  const request = useMemo(
    () => ({ manager, query, cursor, attempt }),
    [manager, query, cursor, attempt],
  );
  const displayed = useRef<typeof request | null>(null);
  const { width, fontScale: systemScale } = useWindowDimensions();
  const fontScale = systemScale * usePreferenceScale();
  const roomyText = width - 94 < 214 * fontScale;
  // Parent memoizes the query for the full lifetime of a category/direction/period.
  useEffect(() => {
    // While a close reverses, keep the already displayed page; fully closing unmounts and forgets it.
    if (!visible || displayed.current === request) return;
    let active = true;
    setResult({ status: "loading" });
    void request.manager.transactions(request.cursor, request.query).then(
      (page) => {
        if (active) {
          displayed.current = request;
          setResult({ status: "ready", page });
        }
      },
      (cause) => {
        if (active)
          setResult({ status: "error", message: errorMessage(cause) });
      },
    );
    return () => {
      active = false;
    };
  }, [request, visible]);
  const transfer =
    query.type === "transfer_in" || query.type === "transfer_out";
  // An uncategorized bucket can consist exclusively of transfers or cash records.
  if (result.status === "ready" && !result.page.items.length && !cursor)
    return transfer ? null : (
      <Text style={common.secondary}>일반 수입·지출 내역이 없어요.</Text>
    );
  return (
    <View style={styles.group}>
      <Text figmaMetrics style={styles.groupLabel}>
        {transfer ? "계좌 이체" : "거래 내역"}
        {result.status === "ready" &&
          (result.page.nextCursor || cursor ? " · 현재 페이지 " : " · ") +
            result.page.items.length +
            "건"}
      </Text>
      {result.status === "loading" ? (
        <Text style={common.secondary} accessibilityLiveRegion="polite">
          거래를 불러오는 중…
        </Text>
      ) : result.status === "error" ? (
        <>
          <Text accessibilityRole="alert" style={common.error}>
            {result.message}
          </Text>
          <PageLink label="거래 다시 조회" action={() => retry((v) => v + 1)} />
        </>
      ) : (
        <>
          <View style={styles.rows}>
            {result.page.items.map((row) => {
              const label = transactionLabel(row);
              return (
                <View
                  key={row.id}
                  style={[styles.detailRow, roomyText && styles.fullWidth]}
                  accessible
                  accessibilityLabel={[
                    label.detail,
                    label.title,
                    label.amount,
                  ].join(", ")}
                >
                  <Text figmaMetrics style={styles.date}>
                    {row.occurredOn.slice(5).replace("-", ".")}
                  </Text>
                  <Text
                    figmaMetrics
                    style={[styles.name, roomyText && styles.flowName]}
                  >
                    {label.title}
                  </Text>
                  <Text figmaMetrics style={styles.amount}>
                    {formatLedgerKrw(row.amountKrw)}
                  </Text>
                </View>
              );
            })}
          </View>
          {(cursor || result.page.nextCursor) && (
            <View style={styles.line}>
              {cursor && <PageLink label="이전 거래" action={onPrevious} />}
              {result.page.nextCursor && (
                <PageLink
                  label="다음 거래"
                  action={() => {
                    if (result.page.nextCursor) onNext(result.page.nextCursor);
                  }}
                />
              )}
            </View>
          )}
        </>
      )}
    </View>
  );
}
function PageLink({ label, action }: { label: string; action: () => void }) {
  return (
    <Pressable accessibilityRole="button" style={styles.link} onPress={action}>
      <Text style={common.link}>{label}</Text>
    </Pressable>
  );
}
const styles = StyleSheet.create({
  drill: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 12,
    borderRadius: 12,
    backgroundColor: colors.background,
  },
  measure: { position: "absolute", top: 0, left: 0, right: 0 },
  group: { gap: 12 },
  rows: { gap: 6, paddingBottom: 2 },
  groupLabel: {
    color: colors.secondary,
    fontSize: 16,
    lineHeight: 19,
    fontWeight: "500",
    includeFontPadding: false,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 20,
  },
  fullWidth: { flexWrap: "wrap" },
  date: {
    color: colors.secondary,
    fontSize: 15,
    lineHeight: 18,
    fontWeight: "400",
    includeFontPadding: false,
    fontVariant: ["tabular-nums"],
  },
  name: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
    fontWeight: "400",
  },
  flowName: { flex: 0, flexGrow: 1, flexShrink: 1, flexBasis: "55%" },
  line: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  amount: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
    flexShrink: 1,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  link: { minHeight: 48, justifyContent: "center", paddingHorizontal: 4 },
});
