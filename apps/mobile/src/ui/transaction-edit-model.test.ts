import { expect, it } from "vitest";
import type { Account, Category, Transaction } from "@account-book/contracts";
import { TransactionSchema } from "@account-book/contracts";
import { ClientError } from "../api/client-error";
import { buildTransactionEdit, editChoiceOptions, hasTransactionEdits, transactionEditDraft, transactionEditFailure } from "./transaction-edit-model";

const id = "11111111-1111-4111-8111-111111111111", accountId = "22222222-2222-4222-8222-222222222222", categoryId = "33333333-3333-4333-8333-333333333333";
const stamp = "2026-11-03T00:00:00.000Z";
const row: Transaction = { id, accountId: null, categoryId: null, kind: "expense", amountKrw: 20000,
  occurredOn: "2026-11-03", memo: null, counterpartyName: "합성 상점", transferId: null,
  version: 4, deletedAt: null, createdAt: stamp, updatedAt: stamp };
const account: Account = { id: accountId, kind: "bank", name: "시험 생활비", currentBalanceKrw: 0, version: 1, archivedAt: null, createdAt: stamp, updatedAt: stamp };
const category: Category = { id: categoryId, kind: "expense", name: "시험 운동", sortOrder: 0, version: 1, archivedAt: null, createdAt: stamp, updatedAt: stamp };
const choices = { accounts: [account], categories: [category] };

it("sends only changed classification fields and original version, never money/time", () => {
  expect(buildTransactionEdit(row, { ...transactionEditDraft(row), accountId, categoryId, memo: "  운동 용품  " }, choices))
    .toEqual({ expectedVersion: 4, accountId, categoryId, memo: "운동 용품" });
  expect(row.accountId).toBeNull();
});
it("does not send an unchanged or whitespace-equivalent edit", () => {
  const draft = { ...transactionEditDraft(row), counterpartyName: " 합성 상점 ", memo: " " };
  expect(hasTransactionEdits(row, draft)).toBe(false);
  expect(buildTransactionEdit(row, draft, choices)).toBeNull();
});
it("explicitly clears relations, counterparty and memo without deleting the transaction", () => {
  const assigned = { ...row, accountId, categoryId, memo: "메모" };
  expect(buildTransactionEdit(assigned, { accountId: null, categoryId: null, counterpartyName: "", memo: "" }, choices))
    .toEqual({ expectedVersion: 4, accountId: null, categoryId: null, counterpartyName: null, memo: null });
});
it("preserves an existing unavailable account/category when editing only a memo", () => {
  const assigned = { ...row, accountId, categoryId };
  expect(buildTransactionEdit(assigned, { ...transactionEditDraft(assigned), memo: "보존" }, { accounts: [], categories: [] }))
    .toEqual({ expectedVersion: 4, memo: "보존" });
});
it.each([{ accounts: [] }, { accounts: [{ ...account, archivedAt: stamp }] }])("rejects unavailable new account", ({ accounts }) => {
  expect(() => buildTransactionEdit(row, { ...transactionEditDraft(row), accountId }, { ...choices, accounts })).toThrow("LEDGER_ACCOUNT_UNAVAILABLE");
});
it.each([{ categories: [] }, { categories: [{ ...category, archivedAt: stamp }] }, { categories: [{ ...category, kind: "income" as const }] }])("rejects absent/archived/wrong-direction new category", ({ categories }) => {
  expect(() => buildTransactionEdit(row, { ...transactionEditDraft(row), categoryId }, { ...choices, categories })).toThrow("LEDGER_CATEGORY_UNAVAILABLE");
});
it.each(["transfer_out", "transfer_in", "opening_balance"] as const)("does not edit %s in the income/expense editor", kind => {
  const nonEditable = TransactionSchema.parse({ ...row, kind, accountId,
    transferId: kind === "opening_balance" ? null : id,
    ...(kind === "opening_balance" ? { direction: "asset" } : {}) });
  expect(() => buildTransactionEdit(nonEditable, { ...transactionEditDraft(nonEditable), memo: "변경" }, choices)).toThrow("LEDGER_VALIDATION_FAILED");
});
it.each([{ memo: "가".repeat(501) }, { counterpartyName: "가".repeat(201) }, { accountId: "not-uuid" }])("rejects invalid fields before transport", patch => {
  expect(() => buildTransactionEdit(row, { ...transactionEditDraft(row), ...patch }, choices)).toThrow();
});
it("accepts the maximum valid text lengths", () => {
  expect(buildTransactionEdit(row, { ...transactionEditDraft(row), counterpartyName: "가".repeat(200), memo: "가".repeat(500) }, choices))
    .toMatchObject({ counterpartyName: "가".repeat(200), memo: "가".repeat(500) });
});
it("keeps an unknown existing option without duplicating active options or guessing deletion", () => {
  expect(editChoiceOptions([account], accountId, "미지정")).toHaveLength(2);
  expect(editChoiceOptions([], accountId, "미지정")).toEqual([
    { id: null, name: "미지정" }, { id: accountId, name: "현재 지정된 항목 (목록에 없음 · 유지 가능)" },
  ]);
});
it.each(["NETWORK", "INVALID_RESPONSE", "LEDGER_VERSION_CONFLICT", "LEDGER_NOT_FOUND", "SESSION_CHANGED"] as const)("requires reload instead of retry after %s", code => {
  expect(transactionEditFailure(new ClientError(code)).mustReload).toBe(true);
});
it.each(["LEDGER_ACCOUNT_UNAVAILABLE", "LEDGER_CATEGORY_UNAVAILABLE", "LEDGER_VALIDATION_FAILED", "AUTH_RATE_LIMITED"] as const)("keeps editable input for definite rejection %s", code => {
  expect(transactionEditFailure(new ClientError(code)).mustReload).toBe(false);
});
it("does not display raw server or transport errors", () => {
  expect(transactionEditFailure(new Error("private payload")).message).not.toContain("private payload");
});
