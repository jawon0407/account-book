import { expect, it, vi } from "vitest";
import type { Account, Category } from "@account-book/contracts";
import { ClientError } from "../api/client-error";
import { ReferenceManagement, type ReferenceScope } from "./reference-management";

const id = "11111111-1111-4111-8111-111111111111", key = "22222222-2222-4222-8222-222222222222";
const stamp = "2026-11-04T00:00:00.000Z";
const account: Account = { id, name: "합성 생활비", kind: "bank", currentBalanceKrw: 0, version: 2, archivedAt: null, createdAt: stamp, updatedAt: stamp };
const category: Category = { id, name: "합성 운동", kind: "expense", sortOrder: 7, version: 3, archivedAt: null, createdAt: stamp, updatedAt: stamp };
function fixture(scope: ReferenceScope = "accounts") {
  const manager = { accounts: vi.fn().mockResolvedValue({ items: [account] }), categories: vi.fn().mockResolvedValue({ items: [category] }),
    createAccount: vi.fn().mockResolvedValue(account), updateAccount: vi.fn().mockResolvedValue({ ...account, name: "새 이름", version: 3 }), archiveAccount: vi.fn().mockResolvedValue({ ...account, archivedAt: stamp, version: 3 }),
    createCategory: vi.fn().mockResolvedValue(category), updateCategory: vi.fn().mockResolvedValue(category), archiveCategory: vi.fn().mockResolvedValue({ ...category, archivedAt: stamp, version: 4 }) };
  const model = new ReferenceManagement(manager, scope, () => key);
  return { manager, model };
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { resolve, promise }; }
it.each(["accounts", "categories"] as const)("creates a %s reference only after loading and with fixed idempotency key", async scope => {
  const { model, manager } = fixture(scope); model.begin(); expect(model.snapshot().draft).toBeNull();
  await model.load(); expect(manager[scope]).toHaveBeenCalledWith(true);
  model.begin(); model.edit({ name: "  새 이름  " }); await model.save();
  expect(scope === "accounts" ? manager.createAccount : manager.createCategory).toHaveBeenCalledWith(expect.objectContaining({ name: "새 이름", idempotencyKey: key }));
  expect(model.snapshot().draft).toBeNull(); expect(model.snapshot().notice).toBe("저장했습니다.");
});
it("blocks empty, whitespace, unchanged and overlong values before transport", async () => {
  const { model, manager } = fixture(); await model.load(); model.begin(account); await model.save();
  model.edit({ name: "  " }); await model.save(); model.edit({ name: "x".repeat(81) }); await model.save();
  expect(manager.updateAccount).not.toHaveBeenCalled(); expect(model.snapshot().error).toContain("80");
});
it("uses expectedVersion and does not allow changing the original kind", async () => {
  const { model, manager } = fixture(); await model.load(); model.begin(account); model.edit({ kind: "cash" });
  expect(model.snapshot().draft?.kind).toBe("bank"); model.edit({ name: "새 이름" }); await model.save();
  expect(manager.updateAccount).toHaveBeenCalledWith(id, { expectedVersion: 2, name: "새 이름" });
});
it("does not submit twice or close/edit while saving", async () => {
  const { model, manager } = fixture(); const pending = deferred<Account>(); manager.createAccount.mockReturnValue(pending.promise);
  await model.load(); model.begin(); model.edit({ name: "합성" }); const first = model.save(); await model.save();
  model.cancel(); model.edit({ name: "바뀌면 안 됨" }); expect(model.snapshot().draft?.name).toBe("합성");
  expect(manager.createAccount).toHaveBeenCalledTimes(1); pending.resolve(account); await first;
});
it.each(["NETWORK", "LEDGER_VERSION_CONFLICT", "INVALID_RESPONSE"] as const)("preserves draft and blocks replay after %s", async code => {
  const { model, manager } = fixture(); manager.createAccount.mockRejectedValue(new ClientError(code));
  await model.load(); model.begin(); model.edit({ name: "합성" }); await model.save(); await model.save();
  expect(model.snapshot()).toMatchObject({ blocked: true, draft: { name: "합성", key } });
  expect(manager.createAccount).toHaveBeenCalledTimes(1); model.cancel(); await vi.waitFor(() => expect(model.snapshot().loaded).toBe(true));
  expect(model.snapshot().notice).toContain("저장됐을 수");
});
it("archives without removing rows and blocks edit of archived references", async () => {
  const { model, manager } = fixture("categories"); await model.load(); await model.archive(category);
  expect(manager.archiveCategory).toHaveBeenCalledWith(id, { expectedVersion: 3 });
  expect(model.snapshot().items).toHaveLength(1); model.begin(model.snapshot().items[0]); expect(model.snapshot().draft).toBeNull();
});
it("ignores late loads and late writes after disposal", async () => {
  const { model, manager } = fixture(); const old = deferred<{ items: Account[] }>(); manager.accounts.mockReturnValueOnce(old.promise);
  const loading = model.load(); await model.load(); old.resolve({ items: [] }); await loading;
  expect(model.snapshot().items).toEqual([account]);
  const write = deferred<Account>(); manager.createAccount.mockReturnValueOnce(write.promise); model.begin(); model.edit({ name: "합성" });
  const save = model.save(); const before = model.snapshot(); model.dispose(); write.resolve(account); await save; expect(model.snapshot()).toBe(before);
});
