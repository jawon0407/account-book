import { isValidElement, type ReactElement } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import type { SessionManager } from "../auth/session-manager";
import type { ReferenceWorkspace } from "../ledger/reference-workspace";
import { LedgerScreen } from "./ledger-screen";
// 관리 메뉴가 사용하는 네이티브 안전 영역만 격리한다. 기존 동작 검증은 유지한다.
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: "safe-area",
}));
vi.mock("./classification-rules-screen", () => ({
  ClassificationRulesScreen: "rules-modal",
}));
// These tests exercise row actions in an already presented register. The cold
// reveal, retry, and reentry cases use real React state in register-integrated-list.
vi.mock("./register-readiness", () => ({ useRegisterReveal: () => true }));

const state = vi.hoisted(() => ({
  busy: true,
  index: 0,
  values: new Map<number, unknown>(),
  setReview: vi.fn(),
  setEditing: vi.fn(),
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useEffect: () => undefined,
  useLayoutEffect: () => undefined,
  useRef: (value: unknown) => ({ current: value }),
  useState: (value: unknown) => {
    const index = state.index++;
    return [
      index === 2
        ? state.busy
        : state.values.has(index)
          ? state.values.get(index)
          : value,
      (next: unknown) => {
        if (index === 4) state.setReview(next);
        if (index === 5) state.setEditing(next);
        state.values.set(index, next);
      },
    ];
  },
}));
vi.mock("react-native", () => ({
  FlatList: "list",
  Image: "image",
  Pressable: "button",
  Text: "text",
  View: "view",
  Modal: "detail-modal",
  ScrollView: "scroll",
  StyleSheet: { create: (value: unknown) => value },
}));
vi.mock("./transaction-time-review-screen", () => ({
  TransactionTimeReviewScreen: "modal",
}));
vi.mock("./transaction-edit-screen", () => ({
  TransactionEditScreen: "edit-modal",
}));
vi.mock("./reference-management-screen", () => ({
  ReferenceManagementScreen: "management-modal",
}));
vi.mock("./transaction-review-filter", () => ({
  TransactionReviewFilter: "review-filter",
}));
vi.mock("./transaction-filter-screen", () => ({
  TransactionFilterScreen: "search-filter",
}));
vi.mock("./source-mappings-screen", () => ({
  SourceMappingsScreen: "mapping-modal",
}));
vi.mock("./notification-reviews-screen", () => ({
  NotificationReviewsScreen: "duplicates-modal",
}));

function find(
  node: unknown,
  type: string | ((item: ReactElement<Record<string, unknown>>) => boolean),
): ReactElement<Record<string, unknown>> | undefined {
  if (Array.isArray(node))
    return node.map((item) => find(item, type)).find(Boolean);
  if (!isValidElement<{ children?: unknown }>(node)) return undefined;
  if (
    typeof type === "string"
      ? node.type === type
      : type(node as ReactElement<Record<string, unknown>>)
  )
    return node as ReactElement<Record<string, unknown>>;
  return find(node.props.children, type);
}
beforeEach(() => {
  state.index = 0;
  state.values.clear();
  state.setReview.mockClear();
  state.setEditing.mockClear();
});
it.each([true, false])(
  "blocks review entry while a page request is pending: %s",
  (busy) => {
    state.busy = busy;
    const noop = () => undefined;
    const draw = () => {
      state.index = 0;
      return LedgerScreen({
        manager: {} as SessionManager,
        onCreate: noop,
        onCollector: noop,
        onLoadStarted: () => null,
        onLoaded: noop,
        notice: null,
        createLabel: "수기 기록",
        references: {} as ReferenceWorkspace,
        onReferencesChanged: noop,
      });
    };
    const tree = draw();
    const list = find(tree, "list")!;
    const row = {
      id: "synthetic-row",
      kind: "expense",
      amountKrw: 20000,
      occurredOn: "2026-11-03",
      counterpartyName: "합성 상점",
      accountId: null,
      categoryId: null,
    };
    const item = (list.props.renderItem as (arg: unknown) => ReactElement)({
      item: row,
      index: 0,
    });
    const button = find(item, "button")!;
    expect(Boolean(button.props.disabled)).toBe(busy);
    (button.props.onPress as () => void)();
    const detail = find(draw(), "detail-modal");
    expect(Boolean(detail)).toBe(!busy);
    if (detail) {
      const actions = find(
        detail,
        (node) =>
          typeof node.props.onEdit === "function" &&
          typeof node.props.onReview === "function",
      )!;
      (actions.props.onEdit as () => void)();
      (actions.props.onReview as () => void)();
      expect(state.setEditing).toHaveBeenCalledWith(row);
      expect(state.setReview).toHaveBeenCalledWith(row);
    }
  },
);
it("requests unclassified data on the server without accepting a full-list receipt", async () => {
  state.busy = false;
  const transactions = vi
    .fn()
    .mockResolvedValue({ items: [], nextCursor: null });
  const started = vi.fn(),
    loaded = vi.fn();
  const draw = () => {
    state.index = 0;
    return LedgerScreen({
      manager: { transactions } as unknown as SessionManager,
      onCreate: vi.fn(),
      onCollector: vi.fn(),
      onLoadStarted: started,
      onLoaded: loaded,
      notice: null,
      createLabel: "기록",
      references: {} as ReferenceWorkspace,
      onReferencesChanged: vi.fn(),
    });
  };
  const header = () => find(draw(), "list")!.props.ListHeaderComponent;
  const toggle = find(
    header(),
    (node) => node.props.accessibilityLabel === "거래 입력 및 장부 관리",
  )!;
  (toggle.props.onPress as () => void)();
  const menu = find(draw(), (node) => Boolean(node.props.listControls))!;
  const filter = find(menu.props.listControls, "review-filter")!;
  (filter.props.onChange as (value: string) => void)("uncategorized");
  await Promise.resolve();
  await Promise.resolve();
  expect(transactions).toHaveBeenCalledWith(undefined, {
    review: "uncategorized",
  });
  expect(started).not.toHaveBeenCalled();
  expect(loaded).not.toHaveBeenCalled();
});
