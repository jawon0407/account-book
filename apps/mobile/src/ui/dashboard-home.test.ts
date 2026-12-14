// @vitest-environment jsdom
import { createRequire } from "node:module";
import { act, createElement as h, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type { SessionManager } from "../auth/session-manager";
import { HomeTab } from "./dashboard-home";
import { MonthBars } from "./dashboard-month-bars";
const display = vi.hoisted(() => ({ width: 386, height: 800, fontScale: 1 }));

vi.mock("./brand-font", () => import("./brand-font.android"));
vi.mock("../profile/device-profile", () => ({
  readDeviceProfile: async () => null,
}));

vi.mock("react-native", async () => {
  const { createElement } = await import("react");
  const box = ({
    children,
    style,
    accessibilityLabel,
  }: {
    children?: ReactNode;
    style?: object | object[];
    accessibilityLabel?: string;
  }) =>
    createElement(
      "div",
      {
        "aria-label": accessibilityLabel,
        "data-layout": JSON.stringify(
          Object.assign({}, ...[style].flat(Infinity)),
        ),
      },
      children,
    );
  return {
    Text: box,
    ActivityIndicator: () => h("div", { role: "progressbar" }),
    View: box,
    ScrollView: box,
    Image: () => null,
    useWindowDimensions: () => display,
    StyleSheet: {
      create: (s: unknown) => s,
      flatten: (s: unknown) =>
        Object.assign({}, ...[s].flat(Infinity).filter(Boolean)),
    },
    AppState: {
      currentState: "active",
      addEventListener: () => ({ remove() {} }),
    },
    Animated: {
      View: box,
      Value: class {
        setValue() {}
      },
    },
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => true,
      addEventListener: () => ({ remove() {} }),
    },
    Pressable: ({
      children,
      onPress,
    }: {
      children?: ReactNode;
      onPress(): void;
    }) => createElement("button", { onClick: onPress }, children),
  };
});
function elementText(host: HTMLElement, value: string) {
  return [...host.querySelectorAll("div")].find(
    (el) => el.childElementCount === 0 && el.textContent === value,
  );
}
function layout(el: HTMLElement | null | undefined) {
  return el ? JSON.parse(el.dataset.layout ?? "{}") : null;
}
const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
  createRoot(n: HTMLElement): { render(n: ReactNode): void; unmount(): void };
};
it("shows only one immediate spinner while any required home read is pending; a fresh revisit needs no reads", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const session = {status:"ready",userId:"home-fixture"};
  let finish!: (v:{items:never[]}) => void;
  const manager = {snapshot:()=>session,subscribe:()=>()=>{},profile:vi.fn(async()=>({nickname:"합성"})),
    transactions:vi.fn(async()=>({items:[]})), categories:vi.fn(()=>new Promise<{items:never[]}>(r=>{finish=r;})),
    ledgerSummary:vi.fn(async()=>({groupBy:"none", totals:{expenseKrw:1,incomeKrw:2}}))};
  const host=document.createElement("div"),root=createRoot(host);
  const props={manager:manager as unknown as SessionManager,zone:"Asia/Seoul",onLedger:vi.fn()};
  try {
    act(()=>root.render(h(HomeTab,props)));
    expect(host.querySelectorAll('[role="progressbar"]')).toHaveLength(1);
    expect(host.textContent).toBe("");
    await act(async()=>finish({items:[]}));
    expect(host.textContent).toContain("합성님, 반가워요");
    await act(async()=>root.render(null));
    act(()=>root.render(h(HomeTab,props)));
    expect(host.querySelector('[role="progressbar"]')).toBeNull();
    expect(host.textContent).toContain("합성님, 반가워요");
    expect(manager.ledgerSummary).toHaveBeenCalledTimes(2);
    expect(manager.transactions).toHaveBeenCalledTimes(1);
    expect(manager.categories).toHaveBeenCalledTimes(1);
    expect(manager.profile).toHaveBeenCalledTimes(1);
  } finally {await act(async()=>root.unmount());vi.unstubAllGlobals();}
});

it("shows full-month totals and distinguishes device receipt time from confirmed transaction time in recent rows", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-08T12:00:00Z"));
  const session = { status: "ready", userId: "synthetic" };
  const ledgerSummary = vi.fn(async ({ from }: { from: string }) => ({
    groupBy: "none",
    totals:
      from === "2026-11-01"
        ? { expenseKrw: 75, incomeKrw: 60 }
        : { expenseKrw: 100, incomeKrw: 40 },
  }));
  const manager = {
    snapshot: () => session,
    subscribe: () => () => {},
    ledgerSummary,
    profile: async () => ({ nickname: "합성", avatarObjectKey: null }),
    categories: async () => ({ items: [{ id: "c", name: "식비" }] }),
    transactions: async () => ({
      items: ["device_received", "user"].map((source, i) => ({
        id: String(i),
        kind: "expense",
        amountKrw: 25,
        occurredOn: "2026-11-08",
        categoryId: "c",
        accountId: "a",
        counterpartyName: "합성 거래 " + i,
        time: {
          occurredAt: "2026-11-08T03:34:00Z",
          ledgerTimeZone: "Asia/Seoul",
          source,
        },
      })),
    }),
  };
  const host = document.createElement("div"),
    root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        h(HomeTab, {
          manager: manager as unknown as SessionManager,
          zone: "Asia/Seoul",
          onLedger: () => {},
        }),
      ),
    );
    expect(ledgerSummary.mock.calls.map(([query]) => query)).toEqual([
      { from: "2026-11-01", to: "2026-11-30", groupBy: "none" },
      { from: "2026-10-01", to: "2026-10-31", groupBy: "none" },
    ]);
    const expenseChart = host.querySelector<HTMLElement>(
      '[aria-label^="지출."]',
    )!;
    expect(layout(elementText(host, "합성님, 반가워요"))).toMatchObject({
      fontSize: 32,
      lineHeight: 48,
    });
    expect(layout(elementText(host, "11월 한눈에 보기"))).toMatchObject({
      fontSize: 22,
      lineHeight: 33,
    });
    expect(expenseChart.getAttribute("aria-label")).toContain(
      "10월 100원, 11월 75원. 지난달보다 25원 덜 썼어요",
    );
    expect(layout(elementText(expenseChart, "25"))).toMatchObject({
      color: "#DA3535",
      fontWeight: "700",
    });
    expect(
      layout(elementText(expenseChart, "25")?.parentElement),
    ).toMatchObject({
      color: "#333333",
      fontWeight: "700",
      fontSize: 16,
      lineHeight: 19,
    });
    expect(layout(elementText(expenseChart, "10월"))).toMatchObject({
      color: "#526078",
    });
    expect(layout(elementText(expenseChart, "▼ 25%"))).toMatchObject({
      color: "#DA3535",
    });
    expect(layout(elementText(expenseChart, "11월"))).toMatchObject({
      color: "#DA3535",
    });
    expect(layout(elementText(host, "75"))).toMatchObject({ color: "#DA3535" });
    const expenseTab = [...host.querySelectorAll("button")].find(
      (b) => b.textContent === "지출",
    );
    expect(layout(expenseTab?.querySelector("div"))).toMatchObject({
      backgroundColor: "#DA3535",
    });
    expect(
      [...expenseChart.querySelectorAll("div")].map(layout),
    ).toContainEqual(
      expect.objectContaining({ width: 50, backgroundColor: "#DA3535" }),
    );
    expect(layout(elementText(host, "60"))).toMatchObject({ color: "#2844DA" });
    const amount = elementText(host, "60")!.parentElement!;
    expect(amount.textContent).toBe("60원");
    expect(layout(amount)).toMatchObject({
      color: "#162035",
      fontWeight: "700",
    });
    expect(layout(elementText(host, "−25"))).toMatchObject({
      color: "#DA3535",
    });
    expect(host.textContent).toContain("합성님의 돈 흐름을 확인해 보세요.");
    const label = [...host.querySelectorAll("div")].find(
      (el) =>
        el.textContent === "지출" &&
        el.parentElement?.textContent?.includes("75원"),
    );
    expect(JSON.parse(label!.parentElement!.dataset.layout!)).toMatchObject({
      padding: 12,
      borderRadius: 8,
      gap: 4,
    });
    expect(
      JSON.parse(label!.parentElement!.parentElement!.dataset.layout!),
    ).toMatchObject({ gap: 12 });
    await act(async () =>
      Array.from(host.querySelectorAll("button"))
        .find((b) => b.textContent === "수입")!
        .click(),
    );
    const incomeChart = host.querySelector<HTMLElement>(
      '[aria-label^="수입."]',
    )!;
    expect(incomeChart.getAttribute("aria-label")).toContain(
      "10월 40원, 11월 60원. 지난달보다 20원 더 들어왔어요",
    );
    expect(layout(elementText(host, "11월 한눈에 보기"))).toMatchObject({
      fontSize: 24,
      lineHeight: 36,
    });
    expect([...incomeChart.querySelectorAll("div")].map(layout)).toContainEqual(
      expect.objectContaining({ width: 48, backgroundColor: "#2844DA" }),
    );
    expect(layout(elementText(incomeChart, "20"))).toMatchObject({
      color: "#2844DA",
      fontWeight: "700",
    });
    expect(layout(elementText(incomeChart, "11월"))).toMatchObject({
      color: "#2844DA",
    });
    expect(host.textContent).toContain(
      "11.08 · 수신 시각 12:34 (확인 필요) · 식비",
    );
    expect(host.textContent).toContain("11.08 · 12:34 · 식비");
    expect(
      host.querySelector('[aria-label="2026-11-08 · 12:34 · 식비"]'),
    ).not.toBeNull();
    const notice = [...host.querySelectorAll("div")].find(
      (el) => el.textContent === "혜택 소식",
    )?.parentElement?.parentElement;
    expect(notice?.textContent).toBe(
      "혜택 소식예시 소식 1/3추후 업데이트 될 예정입니다",
    );
    expect(notice?.querySelector("button")).toBeNull();
    expect(notice?.closest("button")).toBeNull();
    expect(layout(elementText(host, "혜택 소식"))).toMatchObject({
      fontSize: 18,
      lineHeight: 22,
    });
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("keeps grid and values on the same baseline while giving large labels extra space", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const render = (amount: number) =>
    act(async () =>
      root.render(
        h(MonthBars, {
          metric: "expenseKrw",
          previous: amount,
          current: amount,
          month: "1월",
          lastMonth: "12월",
        }),
      ),
    );
  try {
    await render(0);
    const chart = () =>
      host.querySelector<HTMLElement>('[aria-label^="지출."]')!;
    const grid = () =>
      [...chart().querySelectorAll("div")]
        .map(layout)
        .find(
          (s) =>
            s?.position === "absolute" &&
            s.height >= 94 &&
            s.justifyContent === "space-between",
        );
    expect(chart().getAttribute("aria-label")).toContain(
      "지난달과 지출이 같아요",
    );
    expect(chart().textContent).not.toContain("%");
    expect(grid()).toMatchObject({ bottom: 0 });
    const monthLabel = elementText(chart(), "12월")!;
    expect(layout(monthLabel)).toMatchObject({ fontSize: 14 });
    const lanes = monthLabel.parentElement!;
    const gutter = layout(
      lanes.parentElement!.previousElementSibling as HTMLElement,
    ).width;
    const { paddingLeft, paddingRight } = layout(lanes);
    const rail = 312 - gutter;
    const left = (rail * parseFloat(paddingLeft)) / 100;
    const right = (rail * parseFloat(paddingRight)) / 100;
    const laneWidth = (rail - left - right) / 2;
    expect(gutter).toBe(40);
    expect(
      [0.5, 1.5].map((pos) => Math.round(gutter + left + pos * laneWidth)),
    ).toEqual([113, 233]);
    const baseHeight = grid().height;
    display.fontScale = 2;
    await render(12345678901);
    expect(grid().height).toBeGreaterThan(baseHeight);
    expect(chart().textContent).toContain("12,345,678,901원");
    expect(chart().textContent).toContain("0%");
  } finally {
    display.fontScale = 1;
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
