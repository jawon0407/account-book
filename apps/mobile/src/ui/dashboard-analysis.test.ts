// @vitest-environment jsdom
// Mount real React hooks and handlers; only Android host views and network are replaced.
import { createRequire } from "node:module";
import { act, createElement as h, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type {
  Category,
  LedgerSummary,
  Transaction,
  TransactionListQuery,
} from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import { AnalysisTab } from "./dashboard-analysis";

const dimensions = vi.hoisted(() => ({
  width: 390,
  height: 720,
  fontScale: 1,
}));
const motion = vi.hoisted(() => ({
  reduced: true,
  pieStarts: 0,
  changes: new Set<(reduced: boolean) => void>(),
}));
vi.mock("react-native", async () => {
  const {
    createElement: h,
    Fragment,
    useImperativeHandle,
    useLayoutEffect,
  } = await import("react");
  type P = {
    children?: ReactNode;
    style?: unknown;
    onPress?: (e?: {
      nativeEvent: { locationX: number; locationY: number };
    }) => void;
    testID?: string;
    accessibilityActions?: { name: string; label: string }[];
    onAccessibilityAction?: (event: {
      nativeEvent: { actionName: string };
    }) => void;
    accessibilityLabel?: string;
    accessibilityState?: { expanded?: boolean; selected?: boolean };
  };
  const layoutOf = (style: unknown) =>
    Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
  return {
    useWindowDimensions: () => dimensions,
    ActivityIndicator: ({ accessibilityLabel }: P) =>
      h("div", { role: "progressbar", "aria-label": accessibilityLabel }),
    Image: ({ style, source }: P & { source: string }) =>
      h("img", { src: source, "data-layout": JSON.stringify(layoutOf(style)) }),
    View: ({
      children,
      style,
      onLayout,
      ref,
    }: P & {
      ref?: import("react").Ref<unknown>;
      onLayout?: (e: {
        nativeEvent: { layout: { width: number; height: number } };
      }) => void;
    }) => {
      useImperativeHandle(ref, () => ({
        measureInWindow: (cb: (...v: number[]) => void) => cb(270, 110, 70, 36),
      }));
      // Expose the requested RN layout rather than inventing jsdom geometry.
      const layout = Object.assign(
        {},
        ...[style].flat(Infinity).filter(Boolean),
      ) as { flexDirection?: string; width?: number };
      const measuredWidth =
        typeof layout.width === "number" ? layout.width : 154;
      useLayoutEffect(() => {
        onLayout?.({
          nativeEvent: { layout: { width: measuredWidth, height: 100 } },
        });
      }, [onLayout, measuredWidth]);
      return h(
        "div",
        {
          "data-direction": layout.flexDirection,
          "data-native-width": layout.width,
          "data-layout": JSON.stringify(layout),
        },
        children,
      );
    },
    Text: ({ children, style }: P) =>
      h("span", { "data-layout": JSON.stringify(layoutOf(style)) }, children),
    Pressable: ({
      children,
      onPress,
      testID,
      accessibilityActions,
      onAccessibilityAction,
      accessibilityLabel,
      accessibilityState,
      style,
    }: P) =>
      h(
        "button",
        {
          onClick: (e: { clientX: number; clientY: number }) =>
            onPress?.({
              nativeEvent: { locationX: e.clientX, locationY: e.clientY },
            }),
          "data-testid": testID,
          "data-accessibility-action": accessibilityActions?.[0]?.label,
          onContextMenu: () => {
            const action = accessibilityActions?.[0];
            if (action)
              onAccessibilityAction?.({
                nativeEvent: { actionName: action.name },
              });
          },
          "aria-label": accessibilityLabel,
          "aria-expanded": accessibilityState?.expanded,
          "aria-selected": accessibilityState?.selected,
          "data-layout": JSON.stringify(layoutOf(style)),
        },
        children,
      ),
    Modal: ({
      children,
      statusBarTranslucent,
      navigationBarTranslucent,
      onRequestClose,
    }: P & {
      statusBarTranslucent?: boolean;
      navigationBarTranslucent?: boolean;
      onRequestClose: () => void;
    }) =>
      h(
        "section",
        {
          role: "dialog",
          "data-edge-to-edge": !!(
            statusBarTranslucent && navigationBarTranslucent
          ),
          onKeyDown: (e: { key: string }) => {
            if (e.key === "Escape") onRequestClose();
          },
        },
        children,
      ),
    ScrollView: ({ children }: P) => h("div", null, children),
    FlatList: ({
      data,
      ListHeaderComponent,
      ListFooterComponent,
      contentContainerStyle,
      renderItem,
      keyExtractor,
    }: {
      data: unknown[];
      ListHeaderComponent: ReactNode;
      ListFooterComponent?: ReactNode;
      contentContainerStyle?: unknown;
      renderItem: (v: { item: unknown; index: number }) => ReactNode;
      keyExtractor: (i: unknown) => string;
    }) =>
      h(
        "main",
        { "data-layout": JSON.stringify(layoutOf(contentContainerStyle)) },
        ListHeaderComponent,
        data.map((item, index) =>
          h(Fragment, { key: keyExtractor(item) }, renderItem({ item, index })),
        ),
        ListFooterComponent,
      ),
    AppState: {
      currentState: "active",
      addEventListener: () => ({ remove: () => {} }),
    },
    Animated: {
      View: ({
        children,
        importantForAccessibility,
        pointerEvents,
      }: P & {
        importantForAccessibility?: string;
        pointerEvents?: string;
      }) =>
        h(
          "div",
          {
            "aria-hidden": importantForAccessibility === "no-hide-descendants",
            "data-pointer-events": pointerEvents,
          },
          children,
        ),
      Value: class {
        setValue() {}
        interpolate() {
          return 1;
        }
      },
      timing: (
        _v: unknown,
        config: { duration: number; useNativeDriver?: boolean },
      ) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        return {
          start(cb?: (end: { finished: boolean }) => void) {
            if (config.duration === 300 && config.useNativeDriver)
              motion.pieStarts++;
            timer = setTimeout(() => cb?.({ finished: true }), config.duration);
          },
          stop() {
            clearTimeout(timer);
          },
        };
      },
    },
    Easing: { out: (fn: unknown) => fn, cubic: (v: number) => v },
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => motion.reduced,
      addEventListener: (_event: string, cb: (v: boolean) => void) => {
        motion.changes.add(cb);
        return { remove: () => motion.changes.delete(cb) };
      },
    },
    StyleSheet: {
      create: (v: unknown) => v,
      hairlineWidth: 1,
      absoluteFill: {},
    },
  };
});
const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
  createRoot(n: HTMLElement): { render(n: ReactNode): void; unmount(): void };
};
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  motion.reduced = true;
  motion.pieStarts = 0;
  dimensions.width = 390;
  dimensions.fontScale = 1;
  if (root) await act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const totals = (
  incomeKrw: number,
  expenseKrw: number,
): LedgerSummary["totals"] => ({
  incomeKrw,
  expenseKrw,
  count: 1,
  netChangeKrw: incomeKrw - expenseKrw,
  transferInKrw: 0,
  transferOutKrw: 0,
  linkedReturnKrw: 0,
  compensationKrw: 0,
  incomeExcludingTransfersAndReturnsKrw: incomeKrw,
  expenseExcludingTransfersKrw: expenseKrw,
  netConsumptionKrw: expenseKrw,
  uncertainTimeCount: 0,
});
const data = (amount: number): LedgerSummary => ({
  groupBy: "category",
  totals: totals(0, amount),
  buckets: [{ key: "uncategorized", totals: totals(0, amount) }],
});
function row(id: string, name: string, amount: number): Transaction {
  return {
    id,
    version: 1,
    accountId: null,
    categoryId: null,
    transferId: null,
    kind: "expense",
    occurredOn: "2026-12-01",
    counterpartyName: name,
    memo: null,
    amountKrw: amount,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    deletedAt: null,
  };
}
async function mount(
  summary: () => Promise<LedgerSummary>,
  lists?: (
    c?: string,
    q?: TransactionListQuery,
  ) => Promise<{ items: Transaction[]; nextCursor: string | null }>,
  categories: Category[] = [],
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.setSystemTime(new Date("2026-12-01T09:00:00Z"));
  let state = { status: "ready", userId: "owner-a" };
  const subs = new Set<() => void>();
  const manager = {
    snapshot: () => state,
    subscribe: (cb: () => void) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    categories: async () => ({ items: categories }),
    ledgerSummary: vi.fn(summary),
    transactions: vi.fn(
      lists ?? (async () => ({ items: [], nextCursor: null })),
    ),
  };
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  async function render(zone = "Asia/Seoul") {
    await act(async () => {
      root!.render(
        h(AnalysisTab, {
          manager: manager as unknown as SessionManager,
          zone,
        }),
      );
    });
  }
  await render();
  async function click(text: string) {
    const b = [...container.querySelectorAll("button")].find((x) =>
      (x.getAttribute("aria-label") ?? x.textContent)?.includes(text),
    );
    expect(b).toBeDefined();
    await act(async () => b!.click());
  }
  return {
    container,
    manager,
    click,
    render,
    leaveTab: () => act(() => root!.render(null)),
    switchOwner: async () =>
      act(async () => {
        state = { status: "ready", userId: "owner-b" };
        subs.forEach((cb) => cb());
      }),
  };
}
it("opens real rows and advances their server cursor without replacing the full category total", async () => {
  const pageA = row("00000000-0000-4000-8000-000000000001", "합성 문구점", 25);
  const pageB = row("00000000-0000-4000-8000-000000000002", "합성 마트", 75);
  const ui = await mount(
    async () => data(100),
    async (cursor, q) =>
      q?.type === "transfer_out"
        ? { items: [], nextCursor: null }
        : cursor
          ? { items: [pageB], nextCursor: null }
          : { items: [pageA], nextCursor: "step2" },
  );
  await ui.click("미분류,");
  expect(ui.container.textContent).toContain("합성 문구점");
  await ui.click("다음 거래");
  expect(ui.manager.transactions).toHaveBeenCalledWith("step2", {
    from: "2026-12-01",
    to: "2026-12-31",
    review: "uncategorized",
    type: "expense",
  });
  expect(ui.container.textContent).toContain("합성 마트");
  expect(ui.container.textContent).toContain("100원");
  await ui.click("수입");
  expect(ui.container.textContent).not.toContain("합성 마트");
  expect(ui.container.textContent).toContain("수입 내역이 없어요");
});
const catA = "00000000-0000-4000-8000-000000000003",
  catB = "00000000-0000-4000-8000-000000000004";

it("makes amounts and categories actionable during the first pie sweep and does not restart it on disclosure", async () => {
  vi.useFakeTimers();
  motion.reduced = false;
  const ui = await mount(async () => data(8123));
  expect(motion.pieStarts).toBe(1);
  expect(ui.container.textContent).toContain("전체 지출8,123원");
  await ui.click("미분류,");
  expect(ui.manager.transactions).toHaveBeenCalled();
  expect(motion.pieStarts).toBe(1);
});

it("shows only the loading surface on a cold visit, then reuses the prepared summary on immediate tab re-entry", async () => {
  let finish!: (summary: LedgerSummary) => void;
  const ui = await mount(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  expect(ui.container.textContent).not.toContain("소비 분석");
  expect(ui.container.textContent).not.toContain("내 소비에 맞는 혜택");
  expect(ui.container.querySelector('[role="progressbar"]')).not.toBeNull();
  await act(() => finish(data(8123)));
  expect(ui.container.textContent).toContain("8,123원");
  await ui.leaveTab();
  await ui.render();
  expect(ui.container.textContent).toContain("8,123원");
  expect(ui.manager.ledgerSummary).toHaveBeenCalledTimes(1);
  await ui.render("Asia/Tokyo"); // Same dates but another ledger time zone.
  expect(ui.manager.ledgerSummary).toHaveBeenCalledTimes(2);
  expect(ui.container.querySelector('[role="progressbar"]')).not.toBeNull();
  expect(ui.container.textContent).not.toContain("8,123원");
  await act(() => finish(data(4567)));
  expect(ui.container.textContent).toContain("4,567원");
});

it("keeps period navigation beside its label and anchors only the three mode options below the selector", async () => {
  const ui = await mount(async () => data(100));
  const btn = (label: string) =>
    ui.container.querySelector<HTMLButtonElement>(
      `button[aria-label="${label}"]`,
    );
  const dialog = () =>
    ui.container.querySelector<HTMLElement>('[role="dialog"]');
  const expectRange = (from: string, to: string) =>
    expect(ui.manager.ledgerSummary).toHaveBeenLastCalledWith({
      from,
      to,
      groupBy: "category",
    });
  const trigger = (mode: string) => "분석 기간, " + mode;
  const previous = btn("이전 월간")!;
  expect(previous.parentElement?.textContent).toBe("2026년 12월");
  for (const step of [previous, btn("다음 월간")!]) {
    expect(
      JSON.parse(step.querySelector("img")!.getAttribute("data-layout")!),
    ).toMatchObject({ width: 22, height: 22 });
    expect(JSON.parse(step.getAttribute("data-layout")!)).toMatchObject({
      minWidth: 48,
      minHeight: 48,
    });
  }
  expect(btn(trigger("월간"))?.textContent).toBe("월간");
  await ui.click("다음 월간");
  expectRange("2027-01-01", "2027-01-31");
  await ui.click("이전 월간");
  expect(btn("이전 월간")?.parentElement?.textContent).toContain("2026년 12월");
  expect(ui.manager.ledgerSummary).toHaveBeenCalledTimes(2); // December was prepared before stepping to January.
  await ui.click(trigger("월간"));
  expect(btn(trigger("월간"))?.getAttribute("aria-expanded")).toBe("true");
  expect(dialog()).not.toBeNull();
  expect(dialog()!.getAttribute("data-edge-to-edge")).toBe("true");
  const option = btn("주간")!;
  expect(dialog()!.contains(option)).toBe(true);
  expect(btn("월간")?.getAttribute("aria-selected")).toBe("true");
  expect(dialog()!.textContent).toBe("주간월간연간");
  const menu = option.closest('[data-layout*="absolute"]')!;
  const pos = JSON.parse(menu.getAttribute("data-layout")!);
  expect(pos.top).toBe(150); // 110 origin + 36 trigger height + 4 gap.
  expect(pos.left + pos.width).toBe(340); // trigger's right edge, not the period title's.
  await act(async () => option.click());
  expect(dialog()).toBeNull();
  expectRange("2026-11-30", "2026-12-06");
  await ui.click("이전 주간");
  expectRange("2026-11-23", "2026-11-29");
  await ui.click(trigger("주간"));
  await act(async () => btn("연간")!.click());
  expectRange("2026-01-01", "2026-12-31");
  await ui.click("다음 연간");
  expectRange("2027-01-01", "2027-12-31");
  await ui.click(trigger("연간"));
  await ui.click("기간 선택 닫기");
  expect(dialog()).toBeNull();
  await ui.click(trigger("연간"));
  await act(async () =>
    dialog()!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  expect(dialog()).toBeNull();
  expect(btn("다음 연간")).toBeTruthy();
});

it("discards the anchored menu on a window resize or account change", async () => {
  const ui = await mount(async () => data(100));
  const dialog = () => ui.container.querySelector('[role="dialog"]');
  await ui.click("분석 기간, 월간");
  expect(dialog()).not.toBeNull();
  dimensions.width = 320;
  dimensions.fontScale = 1.6;
  await ui.render();
  expect(dialog()).toBeNull();
  await ui.click("분석 기간, 월간");
  const menu = dialog()!.querySelector('[data-layout*="absolute"]')!;
  const layout = JSON.parse(menu.getAttribute("data-layout")!);
  expect(layout.left + layout.width).toBeLessThanOrEqual(312);
  await ui.switchOwner();
  expect(dialog()).toBeNull();
});

it("uses the approved 390dp chip, drill-down and shared notice geometry without reducing native touch size", async () => {
  const ui = await mount(
    async () => data(100),
    async (_c, q) => ({
      items: q?.type === "expense" ? [row(catA, "합성 거래", 100)] : [],
      nextCursor: null,
    }),
  );
  const find = (s: string) =>
    [...ui.container.querySelectorAll("span")].find(
      (el) => el.textContent === s,
    )!;
  const style = (el: Element | null) =>
    JSON.parse(el?.getAttribute("data-layout") ?? "{}");
  const chip = find("지출");
  expect(style(ui.container.querySelector("main"))).toMatchObject({
    paddingHorizontal: 18,
    paddingTop: 28,
    paddingBottom: 42,
  });
  expect(style(find("2026년 12월"))).toMatchObject({
    fontSize: 22,
    lineHeight: 33,
  });
  expect(style(find("월간"))).toMatchObject({ fontSize: 14, lineHeight: 21 });
  expect(style(find("월간").parentElement)).toMatchObject({
    minWidth: 52,
    minHeight: 35,
  });
  expect(style(chip.closest("button"))).toMatchObject({ minHeight: 48 });
  expect(style(chip.parentElement)).toMatchObject({
    minHeight: 32,
    borderRadius: 16,
    backgroundColor: "#DA3535",
  });
  expect(style(chip).color).toBe("#FFFFFF");
  await ui.click("수입");
  expect(style(find("수입").parentElement).backgroundColor).toBe("#2844DA");
  expect(style(find("지출").parentElement).backgroundColor).not.toBe("#DA3535");
  await ui.click("지출");
  expect(style(find("소비 분석"))).toMatchObject({
    fontSize: 30,
    lineHeight: 36,
  });
  const assertAnalysisLayout = () => {
    for (const label of [
      find("전체 지출"),
      find("미분류 · 100%").previousElementSibling,
    ]) {
      expect(style(label)).toMatchObject({
        fontSize: 18,
        lineHeight: 27,
        fontWeight: "400",
      });
    }
    expect(style(find("100원"))).toMatchObject({
      fontSize: 26,
      lineHeight: 31,
      fontWeight: "700",
    });
    expect(style(find("미분류 · 100%"))).toMatchObject({
      fontSize: 19,
      lineHeight: 23,
      fontWeight: "700",
    });
    expect(style(find("분류별 내역"))).toMatchObject({
      fontSize: 17,
      lineHeight: 20,
      fontWeight: "500",
    });
    expect(style(find("1개 분류"))).toMatchObject({
      fontSize: 16,
      lineHeight: 24,
      fontWeight: "400",
    });
    expect(style(find("분류별 내역").parentElement)).toMatchObject({
      paddingTop: 24,
      paddingBottom: 16,
    });
    const row = style(find("미분류").closest("button"));
    expect(row).toMatchObject({ paddingVertical: 12, gap: 8 });
    expect(
      Math.max(
        row.minHeight ?? 0,
        style(find("미분류")).lineHeight + row.paddingVertical * 2,
      ),
    ).toBe(43);
  };
  assertAnalysisLayout();
  const notice = find("내 소비에 맞는 혜택");
  expect(style(notice)).toMatchObject({ fontSize: 15, lineHeight: 18 });
  expect(style(find("예시 소식 1/3"))).toMatchObject({
    fontSize: 14,
    lineHeight: 17,
  });
  expect(style(find("추후 업데이트 될 예정입니다"))).toMatchObject({
    fontSize: 17,
    lineHeight: 20,
  });
  await ui.click("미분류,");
  const drill = find("거래 내역 · 1건").parentElement?.parentElement ?? null;
  expect(style(drill)).toMatchObject({
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderRadius: 12,
  });
  expect(style(find("거래 내역 · 1건"))).toMatchObject({
    fontSize: 16,
    lineHeight: 19,
    fontWeight: "500",
  });
  expect(style(find("12.01"))).toMatchObject({
    fontSize: 15,
    lineHeight: 18,
    fontWeight: "400",
  });
  expect(find("12.01").parentElement?.lastChild?.textContent).toBe("100원");
  assertAnalysisLayout();
  await ui.click("미분류,");
  assertAnalysisLayout();
});
const refs: Category[] = [catA, catB].map((id, i) => ({
  id,
  kind: "expense",
  name: i === 0 ? "교통" : "도서",
  parentId: null,
  sortOrder: i,
  version: 1,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  archivedAt: null,
}));
it("moves the chart highlight without opening details; scope changes restore the largest category", async () => {
  const ui = await mount(
    async () => ({
      groupBy: "category",
      totals: totals(60, 100),
      buckets: [
        { key: catA, totals: totals(20, 25) },
        { key: catB, totals: totals(40, 75) },
      ],
    }),
    undefined,
    refs,
  );
  const summary = () => ui.container.textContent;
  const touch = async (x: number, y: number) => {
    const plane = ui.container.querySelector(
      '[data-testid="analysis-pie-touch"]',
    );
    expect(plane).toBeTruthy();
    await act(() =>
      plane!.dispatchEvent(
        new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }),
      ),
    );
  };
  expect(summary()).toContain("가장 큰 분류도서 · 75%");
  expect(
    ui.container.querySelector(
      'button[aria-selected="true"][aria-expanded="false"]',
    )?.textContent,
  ).toContain("도서");
  const alternate = ui.container.querySelector(
    '[aria-label^="교통,"][data-accessibility-action="이 분류만 강조"]',
  );
  expect(alternate).not.toBeNull();
  await act(() => {
    alternate!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
  });
  expect(summary()).toContain("선택한 분류교통 · 25%");
  expect(ui.container.querySelector('button[aria-expanded="true"]')).toBeNull();
  expect(ui.manager.transactions).not.toHaveBeenCalled();
  await touch(119, 77);
  expect(summary()).toContain("선택한 분류도서 · 75%");
  await touch(42, 42); // 10:30, in the final quarter from the 162dp canvas center.
  expect(summary()).toContain("선택한 분류교통 · 25%");
  await touch(160, 81); // At r=79 only the selected wedge has paint.
  expect(summary()).toContain("선택한 분류교통 · 25%");
  await touch(25, 25); // The extended tip of the selected quarter.
  expect(summary()).toContain("선택한 분류교통 · 25%");
  await touch(42, 42);
  await touch(1, 1);
  expect(summary()).toContain("선택한 분류교통 · 25%");
  expect(ui.manager.transactions).not.toHaveBeenCalled();
  expect(ui.manager.ledgerSummary).toHaveBeenCalledTimes(1);
  await ui.click("도서,");
  expect(summary()).toContain("선택한 분류도서 · 75%");
  expect(
    ui.container.querySelector(
      'button[aria-selected="true"][aria-expanded="true"]',
    )?.textContent,
  ).toContain("도서");
  await touch(42, 42);
  expect(
    ui.container.querySelector('button[aria-expanded="true"]')?.textContent,
  ).toContain("도서");
  expect(ui.manager.transactions).toHaveBeenCalledTimes(1);
  await ui.click("수입");
  expect(summary()).toContain("가장 큰 분류도서 · 66.7%");
  await ui.click("지출");
  expect(summary()).toContain("가장 큰 분류도서 · 75%");
  await touch(42, 42);
  await ui.click("이전 월간");
  expect(summary()).toContain("가장 큰 분류도서 · 75%");
  await touch(42, 42);
  await ui.switchOwner();
  expect(summary()).toContain("가장 큰 분류도서 · 75%");
});
it("clips a closing detail before removing it, reversing a rapid re-open without a stale close hiding it", async () => {
  vi.useFakeTimers();
  motion.reduced = false;
  const ui = await mount(
    async () => data(100),
    async (_c, q) => ({
      items: q?.type === "expense" ? [row(catA, "합성 다과", 100)] : [],
      nextCursor: null,
    }),
  );
  const detail = () =>
    [...ui.container.querySelectorAll("span")].find(
      (e) => e.textContent === "합성 다과",
    );
  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  await ui.click("미분류,");
  await advance(500);
  // Keep the whole header accessible and expandable without an arrow glyph.
  expect(
    ui.container.querySelector('button[aria-expanded="true"]')?.textContent,
  ).toBe("미분류100%100원");
  await ui.click("미분류,");
  expect(
    detail()?.closest('[aria-hidden="true"][data-pointer-events="none"]'),
  ).toBeTruthy();
  await advance(50);
  await ui.click("미분류,");
  await advance(500);
  // Reversing before unmount must not replay the loading layout and fetch both lists again.
  expect(ui.manager.transactions).toHaveBeenCalledTimes(2);
  expect(detail()).toBeDefined();
  expect(detail()?.closest('[aria-hidden="true"]')).toBeNull();
  await ui.click("미분류,");
  await advance(500);
  expect(detail()).toBeUndefined();
  await ui.click("미분류,");
  expect(ui.manager.transactions).toHaveBeenCalledTimes(4);
});
it("discards even an exiting detail immediately on owner switch or when reduced motion is enabled", async () => {
  vi.useFakeTimers();
  motion.reduced = false;
  const ui = await mount(
    async () => data(100),
    async (_c, q) => ({
      items: q?.type === "expense" ? [row(catA, "합성 비공개", 100)] : [],
      nextCursor: null,
    }),
  );
  await ui.click("미분류,");
  await ui.click("미분류,");
  expect(ui.container.textContent).toContain("합성 비공개");
  await ui.switchOwner();
  expect(ui.container.textContent).not.toContain("합성 비공개");
  await ui.click("미분류,");
  await ui.click("미분류,");
  await act(async () => {
    motion.changes.forEach((cb) => cb(true));
  });
  expect(ui.container.textContent).not.toContain("합성 비공개");
});
it.each([
  [390, 1],
  [320, 1.6],
])(
  "shows the correct largest share, every full legend, and totals at width %s / font %s",
  async (width, fontScale) => {
    Object.assign(dimensions, { width, fontScale });
    const ui = await mount(
      async () => ({
        groupBy: "category",
        totals: totals(0, 200),
        buckets: [
          { key: catA, totals: totals(0, 30) },
          { key: catB, totals: totals(0, 170) },
        ],
      }),
      undefined,
      refs,
    );
    expect(ui.container.textContent).toContain("가장 큰 분류도서 · 85%");
    expect(ui.container.textContent).toContain("2개 분류");
    expect(ui.container.textContent).toContain("전체 지출200원");
    const totalLabel = [...ui.container.querySelectorAll("span")].find(
      (el) => el.textContent === "전체 지출",
    );
    const summaryRegion = totalLabel?.parentElement?.parentElement;
    expect(summaryRegion?.dataset.direction).toBe(
      width === 390 ? "row" : "column",
    );
    const spacing = JSON.parse(summaryRegion!.dataset.layout!);
    if (width === 390) {
      // 162dp paint/hit canvas; the original chart still occupies 154dp
      // of content height and leaves its neighbor the same amount of space.
      expect(162 + 2 * (spacing.marginVertical ?? 0)).toBe(154);
      expect(162 + spacing.gap + (spacing.marginRight ?? 0)).toBe(166);
    } else {
      expect(spacing.gap).toBeGreaterThanOrEqual(12);
      expect(spacing.marginRight ?? 0).toBe(0);
    }
    // Both the 154dp base disk and its expanded edge must fit the native hit canvas.
    expect(
      summaryRegion?.querySelector('[data-native-width="162"]'),
    ).not.toBeNull();
    const labels = [...ui.container.querySelectorAll("button")]
      .map((b) => b.getAttribute("aria-label"))
      .filter((x) => x?.includes("거래 내역"));
    expect(labels).toEqual([
      "도서, 170원, 85%, 거래 내역",
      "교통, 30원, 15%, 거래 내역",
    ]);
  },
);
it("opens one category at a time, discards a closed detail response, and does not reopen after a direction roundtrip", async () => {
  motion.reduced = false;
  vi.useFakeTimers();
  let finish: (v: {
    items: Transaction[];
    nextCursor: null;
  }) => void = () => {};
  const ui = await mount(
    async () => ({
      groupBy: "category",
      totals: totals(35, 100),
      buckets: [
        { key: catA, totals: totals(35, 40) },
        { key: catB, totals: totals(0, 60) },
      ],
    }),
    async (_cursor, q) =>
      q?.categoryId === catA
        ? new Promise((r) => {
            finish = r;
          })
        : { items: [row(catB, "모의 도서점", 60)], nextCursor: null },
    refs,
  );
  await ui.click("교통,");
  await ui.click("도서,");
  const firstRequest = finish;
  await ui.click("교통,");
  await act(async () =>
    firstRequest({ items: [row(catA, "이전 내역", 40)], nextCursor: null }),
  );
  expect(ui.container.textContent).not.toContain("이전 내역");
  await act(async () =>
    finish({ items: [row(catA, "새 내역", 40)], nextCursor: null }),
  );
  expect(ui.container.textContent).toContain("새 내역");
  await ui.click("도서,");
  expect(ui.container.textContent).toContain("모의 도서점");
  expect(
    ui.container.querySelectorAll('button[aria-expanded="true"]'),
  ).toHaveLength(1);
  await ui.click("수입");
  await ui.click("지출");
  expect(
    ui.container.querySelectorAll('button[aria-expanded="true"]'),
  ).toHaveLength(0);
  expect(ui.container.textContent).not.toContain("모의 도서점");
  await ui.click("도서,");
  await ui.click("이전 월간");
  expect(
    ui.container.querySelectorAll('button[aria-expanded="true"]'),
  ).toHaveLength(0);
  expect(ui.container.textContent).not.toContain("모의 도서점");
});
it("does not show a late previous-period response after account switch, and retry recovers a failed current query", async () => {
  let resolve: (v: LedgerSummary) => void = () => {};
  let count = 0;
  const ui = await mount(async () => {
    count++;
    if (count === 1) return data(5432);
    if (count === 2)
      return new Promise<LedgerSummary>((r) => {
        resolve = r;
      });
    if (count === 3) throw Error("do-not-leak");
    return data(8765);
  });
  await ui.click("이전 월간");
  expect(ui.container.textContent).not.toContain("5,432원");
  await ui.switchOwner();
  expect(ui.container.textContent).not.toContain("do-not-leak");
  await ui.click("분석 다시 조회");
  expect(ui.container.textContent).toContain("8,765원");
  await act(async () => resolve(data(9999)));
  expect(ui.container.textContent).not.toContain("9,999원");
  const notice = [...ui.container.querySelectorAll("span")].find(
    (el) => el.textContent === "내 소비에 맞는 혜택",
  )?.parentElement?.parentElement;
  expect(notice?.textContent).toBe(
    "내 소비에 맞는 혜택예시 소식 1/3추후 업데이트 될 예정입니다",
  );
  expect(notice?.querySelector("button")).toBeNull();
  expect(notice?.closest("button")).toBeNull();
  expect(ui.container.textContent).toMatch(
    /현금흐름 기준.*내 소비에 맞는 혜택/u,
  );
});
