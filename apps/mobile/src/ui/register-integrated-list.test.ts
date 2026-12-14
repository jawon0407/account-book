// @vitest-environment jsdom
import { createRequire } from "node:module";
import { act, createElement as h, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type {
  LedgerSummary,
  LedgerSummaryQuery,
  Transaction,
  TransactionListQuery,
} from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import { preparedTabsFor } from "../ledger/prepared-tab-store";
import type { ReferenceWorkspace } from "../ledger/reference-workspace";
import { LedgerScreen } from "./ledger-screen";
import { LedgerFlow } from "./ledger-flow";
import type { ComponentProps } from "react";

const session = { status: "ready" as const, userId: "register-fixture" };

vi.mock("./dashboard-home", () => ({
  HomeTab: ({ onLedger }: { onLedger: () => void }) =>
    h(
      "button",
      { onClick: onLedger, "aria-label": "최근 거래 전체 보기" },
      "전체 보기",
    ),
}));
vi.mock("./dashboard-analysis", () => ({ AnalysisTab: () => null }));
vi.mock("./dashboard-profile", () => ({ ProfileTab: () => null }));
vi.mock("./collector-screen", () => ({ CollectorScreen: () => null }));

vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("react-native", async () => {
  const { createElement: h, Fragment } = await import("react");
  type P = {
    children?: ReactNode;
    style?: object | object[];
    accessibilityLabel?: string;
    accessibilityElementsHidden?: boolean;
    importantForAccessibility?: string;
    onPress?: () => void;
    disabled?: boolean;
  };
  const view = ({
    children,
    accessibilityLabel,
    accessibilityElementsHidden,
    importantForAccessibility,
    style,
  }: P) =>
    h(
      "div",
      {
        "aria-label": accessibilityLabel,
        "aria-hidden": accessibilityElementsHidden,
        "data-native-a11y": importantForAccessibility,
        "data-color": Object.assign({}, ...[style].flat(Infinity)).color,
        "data-weight": Object.assign({}, ...[style].flat(Infinity)).fontWeight,
        "data-font-size": Object.assign({}, ...[style].flat(Infinity)).fontSize,
        "data-min-height": Object.assign({}, ...[style].flat(Infinity))
          .minHeight,
        "data-direction": Object.assign({}, ...[style].flat(Infinity))
          .flexDirection,
      },
      children,
    );
  return {
    ActivityIndicator: ({ accessibilityLabel }: P) =>
      h("div", { role: "progressbar", "aria-label": accessibilityLabel }),
    View: view,
    Text: view,
    ScrollView: view,
    Modal: (props: P & { visible?: boolean }) =>
      props.visible === false ? null : view(props),
    Image: ({ style }: P) =>
      h("i", {
        "data-width": Object.assign({}, ...[style].flat(Infinity)).width,
        "data-height": Object.assign({}, ...[style].flat(Infinity)).height,
      }),
    BackHandler: { addEventListener: () => ({ remove() {} }) },
    Pressable: ({
      children,
      accessibilityLabel,
      onPress,
      disabled,
      style,
    }: P) =>
      h(
        "button",
        {
          "aria-label": accessibilityLabel,
          onClick: onPress,
          disabled,
          "data-min-height": Object.assign({}, ...[style].flat(Infinity))
            .minHeight,
        },
        children,
      ),
    FlatList: ({
      data,
      renderItem,
      keyExtractor,
      ListHeaderComponent,
      ListFooterComponent,
      ListEmptyComponent,
    }: {
      data: Transaction[];
      renderItem: (p: { item: Transaction; index: number }) => ReactNode;
      keyExtractor: (t: Transaction) => string;
      ListHeaderComponent: ReactNode;
      ListFooterComponent: ReactNode;
      ListEmptyComponent: ReactNode;
    }) =>
      h(
        "section",
        null,
        ListHeaderComponent,
        data.length
          ? data.map((item, index) =>
              h(
                Fragment,
                { key: keyExtractor(item) },
                renderItem({ item, index }),
              ),
            )
          : ListEmptyComponent,
        ListFooterComponent,
      ),
    StyleSheet: {
      create: (s: unknown) => s,
      absoluteFill: {},
      hairlineWidth: 1,
    },
    Platform: {
      OS: "android",
      select: (x: { android?: unknown }) => x.android,
    },
  };
});
vi.mock("react-native-safe-area-context", async () => {
  const { createElement: h } = await import("react");
  return {
    SafeAreaView: ({ children }: { children: ReactNode }) =>
      h("div", null, children),
  };
});

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const noRows = { items: [], nextCursor: null };
const noOptions = { items: [] };
const noTotals = {
  groupBy: "day",
  totals: { incomeKrw: 0, expenseKrw: 0, netChangeKrw: 0 },
  buckets: [],
};
const page = (memo: string, nextCursor: string | null = null) => ({
  items: [
    {
      id: memo,
      kind: "expense",
      occurredOn: "2026-12-03",
      amountKrw: 100,
      memo,
      accountId: null,
      categoryId: null,
    },
  ],
  nextCursor,
});
function registerProbe(zone: string | null = "Asia/Seoul") {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
    createRoot(host: Element): {
      render(node: ReactNode): void;
      unmount(): void;
    };
  };
  const host = document.createElement("div"),
    root = createRoot(host);
  const manager = {
    snapshot: () => session,
    transactions: vi.fn(async (): Promise<ReturnType<typeof page>> => noRows),
    accounts: vi.fn(async () => noOptions),
    categories: vi.fn(async () => noOptions),
    ledgerSummary: vi.fn(async () => noTotals),
  };
  const render = async (isActive: boolean) =>
    act(async () =>
      root.render(
        h(LedgerScreen, {
          manager: manager as unknown as SessionManager,
          isActive,
          ...(zone ? { zone } : {}),
          references: {} as ReferenceWorkspace,
          onCreate: vi.fn(),
          onCollector: vi.fn(),
          onLoadStarted: () => null,
          onLoaded: vi.fn(),
          notice: null,
          createLabel: "수기 기록",
          onReferencesChanged: vi.fn(),
        }),
      ),
    );
  const click = async (label: string) => {
    const button = [...host.querySelectorAll("button")].find(
      (b) => b.textContent === label || b.getAttribute("aria-label") === label,
    );
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };
  const onlyLoading = () => {
    expect(host.textContent).not.toContain("거래 내역");
    expect(host.querySelector("section,button")).toBeNull();
    expect(
      host.querySelector(
        '[role="progressbar"][aria-label="콘텐츠 불러오는 중"]',
      ),
    ).not.toBeNull();
  };
  const dispose = async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
  return { host, manager, render, click, onlyLoading, dispose };
}

it.each(["transactions", "accounts", "categories", "ledgerSummary"] as const)(
  "keeps the cold register entirely hidden when %s is the last pending request, then reveals a confirmed empty month",
  async (last) => {
    const v = registerProbe(),
      gate = deferred<void>();
    const wait = async <T>(result: T) => {
      await gate.promise;
      return result;
    };
    if (last === "transactions")
      v.manager.transactions.mockImplementationOnce(() => wait(noRows));
    else if (last === "ledgerSummary")
      v.manager.ledgerSummary.mockImplementationOnce(() => wait(noTotals));
    else v.manager[last].mockImplementationOnce(() => wait(noOptions));
    try {
      await v.render(true);
      v.onlyLoading();
      await act(async () => gate.resolve());
      expect(v.host.textContent).toContain("이 조건에 해당하는 거래가 없어요");
      expect(v.host.textContent).not.toContain("확인 중");
    } finally {
      await v.dispose();
    }
  },
);

it("does not publish an options failure early; aggregate and options errors are visible and retryable", async () => {
  const v = registerProbe(),
    categories = deferred<typeof noOptions>();
  v.manager.accounts.mockRejectedValueOnce(new Error("network"));
  v.manager.categories.mockReturnValueOnce(categories.promise);
  v.manager.ledgerSummary.mockRejectedValueOnce(new Error("network"));
  try {
    await v.render(true);
    v.onlyLoading();
    await act(async () => categories.resolve(noOptions));
    expect(v.host.textContent).toContain("계좌·분류 이름을 불러오지 못했어요");
    expect(v.host.textContent).toContain("합계를 불러오지 못했어요");
    const retried = deferred<typeof noTotals>();
    v.manager.ledgerSummary.mockReturnValueOnce(retried.promise);
    await v.click("다시 불러오기");
    v.onlyLoading();
    await act(async () => retried.resolve(noTotals));
    expect(v.host.textContent).not.toContain("못했어요");
    expect(v.host.textContent).toContain("이 조건에 해당하는 거래가 없어요");
    for (const key of [
      "accounts",
      "categories",
      "transactions",
      "ledgerSummary",
    ] as const)
      expect(v.manager[key]).toHaveBeenCalledTimes(2);
  } finally {
    await v.dispose();
  }
});

it.each(["time", "version"] as const)(
  "reuses a warm register but rechecks all three parts together on %s invalidation",
  async (cause) => {
    const v = registerProbe();
    const now = new Date("2026-12-04T00:00:00Z").valueOf();
    vi.setSystemTime(now);
    v.manager.transactions.mockResolvedValueOnce(page("첫 거래", "next"));
    const more = deferred<ReturnType<typeof page>>();
    v.manager.transactions.mockReturnValueOnce(more.promise);
    const freshTotals = deferred<typeof noTotals>();
    try {
      await v.render(true);
      await v.click("이전 거래 더 보기");
      expect(v.host.textContent).toContain("첫 거래");
      expect(v.host.querySelector('[role="progressbar"]')).toBeNull();
      await act(async () => more.resolve(page("다음 페이지")));
      await v.render(false);
      vi.setSystemTime(now + 29_999);
      await v.render(true);
      expect(v.host.textContent).toContain("다음 페이지");
      expect(v.manager.transactions).toHaveBeenCalledTimes(2);
      await v.render(false);
      if (cause === "time") vi.setSystemTime(now + 30_001);
      else preparedTabsFor(session).invalidate();
      v.manager.transactions.mockResolvedValueOnce(page("갱신된 장부"));
      v.manager.ledgerSummary.mockReturnValueOnce(freshTotals.promise);
      await v.render(true);
      v.onlyLoading();
      await act(async () => freshTotals.resolve(noTotals));
      expect(v.host.textContent).toContain("갱신된 장부");
      expect(v.host.textContent).not.toContain("다음 페이지");
      expect(v.manager.transactions).toHaveBeenCalledTimes(3);
      for (const key of ["accounts", "categories", "ledgerSummary"] as const)
        expect(v.manager[key]).toHaveBeenCalledTimes(2);
    } finally {
      await v.dispose();
    }
  },
);

it("holds the unbounded first page until its actual per-day totals arrive, without repeating day requests after reveal", async () => {
  const v = registerProbe(null),
    daily = deferred<typeof noTotals>();
  const first = page("무기한 거래");
  const second = { ...page("전날 거래").items[0]!, occurredOn: "2026-12-02" };
  v.manager.transactions.mockResolvedValueOnce({
    items: [...first.items, second],
    nextCursor: null,
  });
  v.manager.ledgerSummary
    .mockResolvedValueOnce({ ...noTotals, groupBy: "none" })
    .mockReturnValueOnce(daily.promise);
  try {
    await v.render(true);
    v.onlyLoading();
    await act(async () => daily.resolve(noTotals));
    expect(v.host.textContent).toContain("무기한 거래");
    expect(v.host.textContent).not.toContain("일 합계 확인 중");
    expect(v.manager.ledgerSummary).toHaveBeenCalledTimes(2);
  } finally {
    await v.dispose();
  }
});

it("rejects an older pending first page after a write and reentry", async () => {
  const v = registerProbe(),
    old = deferred<ReturnType<typeof page>>();
  v.manager.transactions
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(page("새 목록"));
  try {
    await v.render(true);
    await v.render(false);
    preparedTabsFor(session).invalidate();
    await v.render(true);
    expect(v.host.textContent).toContain("새 목록");
    await act(async () => old.resolve(page("폐기할 목록")));
    expect(v.host.textContent).not.toContain("폐기할 목록");
    expect(v.manager.transactions).toHaveBeenCalledTimes(2);
  } finally {
    await v.dispose();
  }
});

it("keeps a pending new month atomic on immediate reentry without fetching it twice", async () => {
  const v = registerProbe(),
    delayed = deferred<ReturnType<typeof page>>();
  v.manager.transactions
    .mockResolvedValueOnce(page("기존 월"))
    .mockReturnValueOnce(delayed.promise);
  try {
    await v.render(true);
    await v.click("이전 달");
    await v.render(false);
    await v.render(true);
    v.onlyLoading();
    await act(async () => delayed.resolve(page("선택한 월")));
    expect(v.host.textContent).toContain("선택한 월");
    expect(v.manager.transactions).toHaveBeenCalledTimes(2);
  } finally {
    await v.dispose();
  }
});

it("shows a failed first-page read, not a fake empty ledger, and recovers on retry", async () => {
  const v = registerProbe();
  v.manager.transactions
    .mockRejectedValueOnce(new Error("network"))
    .mockResolvedValueOnce(page("재조회 행"));
  try {
    await v.render(true);
    expect(v.host.textContent).toContain("조회가 완료되지 않았어요");
    expect(v.host.textContent).not.toContain(
      "이 조건에 해당하는 거래가 없어요",
    );
    await v.click("다시 불러오기");
    expect(v.host.textContent).toContain("재조회 행");
  } finally {
    await v.dispose();
  }
});

it("does not wait for a nonexistent total when reentering a stale income-filtered register", async () => {
  const v = registerProbe(),
    accounts = deferred<typeof noOptions>();
  try {
    await v.render(true);
    await v.click("거래 입력 및 장부 관리");
    await v.click("수입");
    await v.render(false);
    preparedTabsFor(session).invalidate();
    v.manager.accounts.mockReturnValueOnce(accounts.promise);
    await v.render(true);
    v.onlyLoading();
    await act(async () => accounts.resolve(noOptions));
    expect(v.host.textContent).toContain("조건에 맞는 거래만");
    expect(v.manager.ledgerSummary).toHaveBeenCalledTimes(1);
    expect(v.manager.transactions).toHaveBeenLastCalledWith(
      undefined,
      expect.objectContaining({ type: "income" }),
    );
  } finally {
    await v.dispose();
  }
});

it("keeps one inclusive day header and both full sums across cursor pages, including uncategorized cash movements", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.setSystemTime(new Date("2026-12-04T00:00:00Z"));
  const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
    createRoot: (c: Element) => {
      render: (r: ReactNode) => void;
      unmount: () => void;
    };
  };
  const c = document.createElement("div");
  const root = createRoot(c);
  const day = "2026-12-04";
  const mk = (
    id: string,
    kind: "expense" | "income",
    amountKrw: number,
  ): Transaction => ({
    id,
    kind,
    amountKrw,
    version: 1,
    accountId: null,
    categoryId: null,
    transferId: null,
    occurredOn: day,
    counterpartyName: null,
    memo: id,
    createdAt: day + "T00:00:00Z",
    updatedAt: day + "T00:00:00Z",
    deletedAt: null,
  });
  const totals: LedgerSummary["totals"] = {
    incomeKrw: 7200,
    expenseKrw: 820,
    count: 2,
    netChangeKrw: 6380,
    transferInKrw: 0,
    transferOutKrw: 0,
    linkedReturnKrw: 0,
    compensationKrw: 0,
    incomeExcludingTransfersAndReturnsKrw: 7200,
    expenseExcludingTransfersKrw: 820,
    netConsumptionKrw: 820,
    uncertainTimeCount: 0,
  };
  const manager = {
    snapshot: () => session,
    accounts: async () => ({ items: [] }),
    categories: async () => ({ items: [] }),
    transactions: async (cursor?: string, q?: TransactionListQuery) =>
      q?.from && q.from === q.to && q.from !== day
        ? { items: [], nextCursor: null }
        : {
            items: cursor
              ? [
                  mk("입금 항목", "income", 7200),
                  {
                    ...mk("이체 출금", "expense", 100),
                    kind: "transfer_out",
                    transferId: "transfer",
                    accountId: "account",
                    categoryId: null,
                  },
                  {
                    ...mk("부채 시작", "expense", 200),
                    kind: "opening_balance",
                    direction: "liability",
                    accountId: "account",
                    transferId: null,
                    categoryId: null,
                  },
                ]
              : [mk("결제 항목", "expense", 820)],
            nextCursor: cursor ? null : "next",
          },
    ledgerSummary: async (q: LedgerSummaryQuery) =>
      q.groupBy === "none"
        ? {
            groupBy: "none",
            totals: { ...totals, incomeKrw: 99999 },
            buckets: [],
          }
        : {
            groupBy: "day",
            totals,
            buckets: [{ key: day, totals }],
          },
  };
  try {
    await act(async () =>
      root.render(
        h(LedgerScreen, {
          manager: manager as unknown as SessionManager,
          references: {} as ReferenceWorkspace,
          zone: "Asia/Seoul",
          onCreate: () => {},
          onCollector: () => {},
          onLoadStarted: () => null,
          onLoaded: () => {},
          notice: null,
          createLabel: "거래 입력",
          onReferencesChanged: () => {},
        }),
      ),
    );
    const amount = () => c.querySelectorAll('[aria-label="수입 7,200원"]');
    const inkOf = (scope: ParentNode, label: string) =>
      [...scope.querySelectorAll("div")].find(
        (n) => !n.children.length && n.textContent === label,
      )?.dataset.color;
    expect(amount()).toHaveLength(1);
    expect(
      c.querySelector<HTMLElement>('[aria-label="지출 820원"]')?.dataset.color,
    ).toBe("#DA3535");
    expect(inkOf(c, "820원")).toBe("#DA3535");
    const expenseRow = [...c.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("결제 항목"),
    )!;
    expect(inkOf(expenseRow, "−820원")).toBe("#DA3535");
    expect(expenseRow.dataset.minHeight).toBe("64");
    await act(async () => expenseRow.click());
    const detail = [...c.querySelectorAll("div")].find(
      (n) => !n.children.length && n.textContent === "거래 상세",
    )!.parentElement!.parentElement!;
    expect(inkOf(detail, "−820원")).toBe("#DA3535");
    await act(async () =>
      detail
        .querySelector<HTMLButtonElement>('button[aria-label="닫기"]')!
        .click(),
    );
    expect(c.textContent).toContain("결제 항목");
    expect(c.textContent).toContain("미분류");
    expect(c.textContent).not.toContain("입금 항목");
    const more = [...c.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("이전 거래 더 보기"),
    )!;
    await act(async () => more.click());
    expect(amount()).toHaveLength(1);
    expect(c.textContent).toContain("입금 항목");
    expect(inkOf(c, "−100원")).toBe("#C34343");
    expect(inkOf(c, "−200원")).toBe("#C34343");
    expect(inkOf(c, "+7,200원")).toBe("#2844DA");
    expect(c.textContent).not.toContain("정리 조건");
    const clickLabel = async (label: string) => {
      const b = [...c.querySelectorAll("button")].find((item) =>
        item.getAttribute("aria-label")?.startsWith(label),
      );
      expect(b).toBeDefined();
      await act(async () => b!.click());
    };
    await clickLabel("거래 달력 열기");
    const calendarDay = c.querySelector('button[aria-label^="12월 4일"]')!;
    expect(inkOf(calendarDay, "820")).toBe("#DA3535");
    expect(calendarDay.getAttribute("data-min-height")).toBe("72");
    expect(
      c
        .querySelector('button[aria-label="이전 달"] i')
        ?.getAttribute("data-width"),
    ).toBe("20");
    const month = [...c.querySelectorAll("div")].find(
      (n) => !n.children.length && n.textContent === "2026년 12월",
    );
    expect(month?.dataset.weight).toBe("500");
    expect(month?.dataset.fontSize).toBe("20");
    const title = [...c.querySelectorAll("div")].find(
      (n) => !n.children.length && n.textContent === "거래 달력",
    )!;
    expect(title.dataset.fontSize).toBe("30");
    expect(month?.parentElement?.parentElement?.dataset.direction).toBe("row");
    expect(month?.parentElement?.parentElement?.contains(title)).toBe(true);
    expect(c.textContent).not.toContain(
      "날짜를 선택해 수입과 지출을 확인하세요.",
    );
    expect(c.querySelector('button[aria-label="전체 목록"]')).toBeNull();
    expect(inkOf(c, "일")).toBe("#C34343");
    expect(
      [...c.querySelectorAll("button")].some((b) =>
        b.textContent?.includes("모든 분류"),
      ),
    ).toBe(true);
    await clickLabel("12월 4일");
    expect(
      c.querySelector<HTMLElement>('[aria-label="지출 820원"]')?.dataset.color,
    ).toBe("#DA3535");
    expect(inkOf(c, "−820원")).toBe("#DA3535");
    await clickLabel("더 보기");
    const savedDayRow = [...c.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("입금 항목"),
    )!;
    await act(async () => savedDayRow.click());
    expect(c.textContent).toContain("거래 상세");
    await clickLabel("닫기");
    expect(c.textContent).toContain("입금 항목");
    expect(inkOf(c, "−100원")).toBe("#C34343");
    await clickLabel("닫기");
    await clickLabel("12월 5일");
    expect(c.querySelector('[aria-label="수입 0원"]')).not.toBeNull();
    expect(c.querySelector('[aria-label="지출 0원"]')).not.toBeNull();
    expect(c.textContent).toContain("이 날짜에는 거래 내역이 없어요");
    await clickLabel("닫기");
    // The calendar contains adjacent-month numbers for context but cannot select them.
    expect(
      [...c.querySelectorAll("div")].filter(
        (n) => !n.children.length && n.textContent === "29",
      ),
    ).toHaveLength(2);
    expect(c.querySelector('button[aria-label^="11월 29일"]')).toBeNull();
    await clickLabel("거래 목록 보기");
    await clickLabel("거래 입력 및 장부 관리");
    const all = [...c.querySelectorAll("button")].find(
      (b) => b.textContent === "전체 기록 조회",
    );
    expect(all).toBeDefined();
    await act(async () => all!.click());
    expect(c.textContent).toContain("99,999원");
    await clickLabel("거래 달력 열기");
    expect(c.textContent).not.toContain("99,999원");
    expect(c.textContent).toContain("7,200원");
  } finally {
    await act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("returns to the ledger list from another tab or the Home shortcut, but not on a same-tab tap", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
    createRoot(host: Element): {
      render(node: ReactNode): void;
      unmount(): void;
    };
  };
  const host = document.createElement("div"),
    root = createRoot(host);
  const day = "2026-12-04";
  vi.setSystemTime(new Date(day + "T00:00:00Z"));
  const manager = {
    snapshot: () => session,
    accounts: async () => ({ items: [{ id: "bank", name: "검수 계좌" }] }),
    categories: async () => ({
      items: [{ id: "food", name: "검수 분류", parentId: null }],
    }),
    transactions: vi.fn(async (cursor?: string, q?: TransactionListQuery) => ({
      items:
        cursor || q?.from === q?.to
          ? [
              {
                id: "unique",
                kind: "expense",
                memo: cursor ? "보존한 두 번째 페이지" : "하루만의 내역",
                occurredOn: "2026-11-03",
                amountKrw: 155,
                accountId: "bank",
                categoryId: "food",
              },
            ]
          : [],
      nextCursor: !cursor && q?.from !== q?.to ? "page-2" : null,
    })),
    ledgerSummary: async () => ({
      groupBy: "day",
      totals: { incomeKrw: 0, expenseKrw: 0, netChangeKrw: 0 },
      buckets: [],
    }),
  };
  let state = {
    screen: "ledger",
    tab: "home",
    listVersion: 1,
    context: { ledgerTimeZone: "Asia/Seoul" },
  };
  const listeners = new Set<() => void>();
  const workspace = {
    beginListCheck: vi.fn(() => ({ check: true })),
    markListChecked: vi.fn(),
    snapshot: () => state,
    subscribe: (f: () => void) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    load: async () => {},
    selectTab: (tab: string) => {
      state = { ...state, tab };
      listeners.forEach((f) => f());
    },
  };
  const click = async (label: string) => {
    const button = [...host.querySelectorAll("button")].find(
      (b) => b.getAttribute("aria-label") === label || b.textContent === label,
    );
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };
  try {
    await act(async () =>
      root.render(
        h(LedgerFlow, {
          manager,
          workspace,
          enrollment: {},
          references: {},
          onEditDeviceProfile: () => {},
        } as unknown as ComponentProps<typeof LedgerFlow>),
      ),
    );
    expect(manager.transactions).not.toHaveBeenCalled();
    await click("장부");
    await click("이전 달");
    await click("모든 계좌 ▾");
    await click("검수 계좌");
    await click("모든 분류 ▾");
    expect(
      host
        .querySelector('button[aria-label="닫기"] i')
        ?.getAttribute("data-width"),
    ).toBe("30");
    await click("검수 분류");
    await click("이전 거래 더 보기");
    const query = {
      from: "2026-11-01",
      to: "2026-11-30",
      accountIds: ["bank"],
      categoryIds: ["food"],
    };
    expect(manager.transactions).toHaveBeenLastCalledWith("page-2", query);
    await click("분석");
    await click("장부");
    expect(host.textContent).toContain("보존한 두 번째 페이지");
    for (const [from, enter] of [
      ["분석", "장부"],
      ["내 정보", "장부"],
      ["홈", "최근 거래 전체 보기"],
    ] as const) {
      await click("거래 달력 열기");
      await click("장부");
      expect(host.textContent).toContain("거래 달력");
      const dateButton = host.querySelector<HTMLButtonElement>(
        'button[aria-label^="11월 3일"]',
      )!;
      await act(async () => dateButton.click());
      expect(host.textContent).toContain("하루만의 내역");
      expect(manager.transactions).toHaveBeenLastCalledWith(undefined, {
        ...query,
        from: "2026-11-03",
        to: "2026-11-03",
      });
      const calls = manager.transactions.mock.calls.length;
      await click(from);
      expect(
        host.querySelector(
          '[aria-hidden=true][data-native-a11y="no-hide-descendants"]',
        ),
      ).not.toBeNull();
      await click(enter);
      expect(host.textContent).toContain("거래 내역");
      expect(host.textContent).not.toContain("거래 달력");
      expect(host.textContent).not.toContain("하루만의 내역");
      expect(host.textContent).toContain("보존한 두 번째 페이지");
      expect(host.textContent).toContain("검수 계좌 ▾");
      expect(host.textContent).toContain("검수 분류 ▾");
      expect(host.textContent).toContain("2026년 11월");
      expect(manager.transactions).toHaveBeenCalledTimes(calls);
    }
    let release!: () => void;
    const delayed = () =>
      new Promise<void>((resolve) => {
        release = resolve;
      });
    const slowRow = {
      id: "slow",
      kind: "expense",
      memo: "늦은 거래 응답",
      occurredOn: "2026-11-03",
      amountKrw: 12,
      accountId: "bank",
      categoryId: "food",
    };
    manager.transactions.mockImplementationOnce(async () => {
      await delayed();
      return { items: [slowRow], nextCursor: null };
    });
    await click("거래 달력 열기");
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label^="11월 3일"]')!
        .click(),
    );
    await click("분석");
    await click("장부");
    await act(async () => release());
    expect(host.textContent).not.toContain("늦은 거래 응답");
    expect(host.textContent).toContain("보존한 두 번째 페이지");
    expect(workspace.beginListCheck).not.toHaveBeenCalled();
    await click("거래 입력 및 장부 관리");
    manager.transactions.mockImplementationOnce(async () => {
      await delayed();
      return { items: [], nextCursor: null };
    });
    await click("전체 기록 조회");
    expect(workspace.beginListCheck).toHaveBeenCalledOnce();
    await click("홈");
    await click("최근 거래 전체 보기");
    await act(async () => release());
    expect(workspace.markListChecked).not.toHaveBeenCalled();
  } finally {
    await act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
