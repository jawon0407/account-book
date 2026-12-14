import { isValidElement, type ReactElement } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { TransactionSchema, type Transaction } from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import { ClientError } from "../api/client-error";
import { TransactionEditScreen } from "./transaction-edit-screen";

// Native views are inert; state/ref slots persist across renders so the real screen's
// async handlers, re-entry guards and cleanup run without a device renderer dependency.
const hooks = vi.hoisted(() => ({ values: [] as unknown[], index: 0,
  effects: [] as (() => void | (() => void))[], cleanup: [] as (() => void)[], mounted: false }));
vi.mock("react", async original => ({ ...await original<typeof import("react")>(),
  useState: (initial: unknown) => {
    const slot = hooks.index++;
    if (!(slot in hooks.values)) hooks.values[slot] = typeof initial === "function" ? initial() : initial;
    return [hooks.values[slot], (value: unknown) => { hooks.values[slot] = typeof value === "function" ? value(hooks.values[slot]) : value; }];
  },
  useRef: (initial: unknown) => {
    const slot = hooks.index++;
    if (!(slot in hooks.values)) hooks.values[slot] = { current: initial };
    return hooks.values[slot];
  },
  useEffect: (effect: () => void | (() => void)) => { if (!hooks.mounted) hooks.effects.push(effect); },
}));
vi.mock("./app-typography", () => ({Text:"text",TextInput:"input"}));
vi.mock("react-native", () => ({ Alert: { alert: vi.fn() }, KeyboardAvoidingView: "keyboard", Modal: "modal", Platform: { OS: "android" }, Text: "text" }));
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "safe" }));
vi.mock("./theme", () => ({ common: {} }));
vi.mock("./form-controls", () => ({ Action: "action", FormPage: "form" }));
vi.mock("./transaction-edit-fields", () => ({ TransactionEditFields: "fields" }));

type Props = Record<string, unknown>;
function find(node: unknown, type: string, label?: string): ReactElement<Props> | undefined {
  if (Array.isArray(node)) return node.map(child => find(child, type, label)).find(Boolean);
  if (!isValidElement<Props>(node)) return undefined;
  if (node.type === type && (!label || node.props.label === label)) return node;
  return find(node.props.children, type, label);
}
function textOf(node: unknown): string {
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<Props>(node)) return textOf(node.props.children);
  return typeof node === "string" ? node : "";
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const row: Transaction = { id: "11111111-1111-4111-8111-111111111111", kind: "expense", amountKrw: 20000,
  accountId: null, categoryId: null, transferId: null, occurredOn: "2026-11-03", counterpartyName: "시험", memo: null,
  version: 4, deletedAt: null, createdAt: "2026-11-03T00:00:00.000Z", updatedAt: "2026-11-03T00:00:00.000Z" };
beforeEach(() => { vi.clearAllMocks(); hooks.values = []; hooks.index = 0; hooks.effects = []; hooks.cleanup = []; hooks.mounted = false; });
function setup(original: Transaction = row) {
  const manager = { accounts: vi.fn().mockResolvedValue({ items: [] }), categories: vi.fn().mockResolvedValue({ items: [] }),
    updateTransaction: vi.fn<SessionManager["updateTransaction"]>().mockResolvedValue(original), createTransaction: vi.fn() };
  const onSaved = vi.fn(), onClose = vi.fn();
  function render() {
    hooks.index = 0;
    const tree = TransactionEditScreen({ row: original, manager: manager as unknown as SessionManager, onSaved, onClose });
    if (!hooks.mounted) {
      hooks.mounted = true;
      for (const effect of hooks.effects) { const cleanup = effect(); if (cleanup) hooks.cleanup.push(cleanup); }
    }
    return tree;
  }
  const fields = () => find(render(), "fields")!.props;
  const action = (label: string) => find(render(), "action", label)!.props;
  const edit = () => (fields().edit as (patch: unknown) => void)({ memo: "기록" });
  render();
  return { manager, onSaved, render, fields, action, edit,
    ready: () => vi.waitFor(() => expect(fields().locked).toBe(false)),
    unmount: () => hooks.cleanup.forEach(cleanup => cleanup()) };
}
it("sends one versioned PATCH on duplicate presses and closes only after success", async () => {
  const screen = setup(); await screen.ready(); screen.edit();
  const write = deferred<Transaction>(); screen.manager.updateTransaction.mockReturnValue(write.promise);
  const save = screen.action("이 거래 저장").action as () => void;
  save(); save();
  expect(screen.manager.updateTransaction).toHaveBeenCalledTimes(1);
  expect(screen.manager.updateTransaction).toHaveBeenCalledWith(row.id, { expectedVersion: 4, memo: "기록" });
  expect(screen.onSaved).not.toHaveBeenCalled();
  write.resolve(row); await vi.waitFor(() => expect(screen.onSaved).toHaveBeenCalledTimes(1));
});
const missingName = { ...row, version: 3, counterpartyName: null, memo: " 기존 메모 " };
function prepareName(screen: ReturnType<typeof setup>) {
  (screen.fields().edit as (patch: unknown) => void)({ counterpartyName: " 가상상점 " });
  (screen.action("변경 내용 확인").action as () => void)();
  expect(textOf(screen.render())).toContain("거래 상대명: 미확인 → 가상상점");
  return { confirm: screen.action("이 거래에 저장").action as () => void,
    cancel: screen.action("다시 편집").action as () => void };
}
it("previews the name and changes just one existing expense, without changing its amount or count", async () => {
  const screen = setup(missingName); await screen.ready();
  const ledger = new Map<string, Transaction>([[missingName.id, missingName]]);
  screen.manager.updateTransaction.mockImplementation(async (id, { expectedVersion, ...changes }) => {
    const original = ledger.get(id)!;
    expect(original.version).toBe(expectedVersion);
    const updated = TransactionSchema.parse({ ...original, ...changes, version: expectedVersion + 1 });
    ledger.set(id, updated);
    return updated;
  });
  const review = prepareName(screen);
  expect(screen.manager.updateTransaction).not.toHaveBeenCalled();
  review.confirm(); review.confirm();
  await vi.waitFor(() => expect(screen.onSaved).toHaveBeenCalledOnce());
  expect(screen.manager.updateTransaction.mock.calls).toEqual([[missingName.id, { expectedVersion: 3, counterpartyName: "가상상점" }]]);
  expect([...ledger.values()]).toEqual([{ ...missingName, counterpartyName: "가상상점", version: 4 }]);
  expect(screen.manager.createTransaction).not.toHaveBeenCalled();
});
it("reviews every changed field when clearing a known name together with a memo edit", async () => {
  const screen = setup(); await screen.ready();
  (screen.fields().edit as (patch: unknown) => void)({ counterpartyName: " ", memo: "새 메모" });
  (screen.action("변경 내용 확인").action as () => void)();
  const preview = textOf(screen.render());
  expect(preview).toContain("거래 상대명: 시험 → 미확인");
  expect(preview).toContain("메모: 없음 → 새 메모");
  expect(preview).not.toMatch(/계좌:|카테고리:/);
  (screen.render().props.onRequestClose as () => void)();
  expect(screen.fields().draft).toMatchObject({ memo: "새 메모" });
  expect(screen.manager.updateTransaction).not.toHaveBeenCalled();
});
it("allows editing again without saving a cancelled or unmounted confirmation", async () => {
  const screen = setup(missingName); await screen.ready();
  const first = prepareName(screen); first.cancel();
  const second = prepareName(screen);
  first.confirm(); screen.unmount(); second.confirm();
  expect(screen.manager.updateTransaction).not.toHaveBeenCalled();
});
it.each(["LEDGER_VERSION_CONFLICT", "LEDGER_NOT_FOUND"] as const)("does not replay a confirmed name edit after %s", async code => {
  const screen = setup(missingName); await screen.ready();
  screen.manager.updateTransaction.mockRejectedValue(new ClientError(code));
  const review = prepareName(screen); review.confirm();
  await vi.waitFor(() => expect(screen.action("닫고 목록 확인").disabled).toBe(false));
  review.confirm();
  (screen.action("변경 내용 확인").action as () => void)();
  expect(find(screen.render(), "action", "이 거래에 저장")).toBeUndefined();
  expect(screen.manager.updateTransaction).toHaveBeenCalledTimes(1);
});
it.each(["NETWORK", "LEDGER_VERSION_CONFLICT"] as const)("keeps the draft and blocks replay after %s", async code => {
  const screen = setup(); await screen.ready(); screen.edit();
  screen.manager.updateTransaction.mockRejectedValue(new ClientError(code));
  (screen.action("이 거래 저장").action as () => void)();
  await vi.waitFor(() => expect(screen.action("닫고 목록 확인").disabled).toBe(false));
  expect(screen.fields().draft).toMatchObject({ memo: "기록" });
  expect(screen.action("이 거래 저장").disabled).toBe(true);
  (screen.action("이 거래 저장").action as () => void)();
  expect(screen.manager.updateTransaction).toHaveBeenCalledTimes(1);
});
it("keeps input editable after a definite rejected category", async () => {
  const screen = setup(); await screen.ready(); screen.edit();
  screen.manager.updateTransaction.mockRejectedValue(new ClientError("LEDGER_CATEGORY_UNAVAILABLE"));
  (screen.action("이 거래 저장").action as () => void)();
  await vi.waitFor(() => expect(screen.fields().locked).toBe(false));
  expect(screen.fields().draft).toMatchObject({ memo: "기록" });
  expect(screen.onSaved).not.toHaveBeenCalled();
});
it("does not close a later screen when an old save resolves after unmount", async () => {
  const screen = setup(); await screen.ready(); screen.edit();
  const write = deferred<Transaction>(); screen.manager.updateTransaction.mockReturnValue(write.promise);
  (screen.action("이 거래 저장").action as () => void)();
  screen.unmount(); write.resolve(row); await write.promise; await Promise.resolve();
  expect(screen.onSaved).not.toHaveBeenCalled();
});
it("ignores an older reference-list response after a newer load succeeds", async () => {
  const screen = setup(); await screen.ready();
  const older = deferred<{ items: [] }>(), newer = deferred<{ items: [] }>();
  screen.manager.accounts.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
  const reload = screen.action("선택 목록 새로 불러오기").action as () => void;
  reload(); reload(); newer.resolve({ items: [] }); await screen.ready();
  older.reject(new ClientError("NETWORK")); await Promise.resolve(); await Promise.resolve();
  expect(screen.fields().locked).toBe(false);
  expect(screen.fields().choices).toEqual({ accounts: [], categories: [] });
  expect(find(screen.render(), "text")!.props.accessibilityRole).toBe("header");
});
