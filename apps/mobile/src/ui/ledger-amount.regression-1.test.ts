import { afterEach, expect, it, vi } from "vitest";
import type { Transaction } from "@account-book/contracts";
import { transactionLabel } from "./ledger-presentation";

// Regression: Android BigInt locale formatting may return ungrouped digits.
// Found by /qa on 2026-11-04. Report: docs/status/2026-11-04-device-design-followup.ko.md
// Value: protects=KRW grouping; fails_when=BigInt locale is required; why_new=Node has Intl support;
// seam=none; no_claim=Android layout (requires physical device).
afterEach(() => vi.restoreAllMocks());
it.each([
  [19800, "−19,800원"],
  [999, "−999원"],
  [9007199254740991, "−9,007,199,254,740,991원"],
])("groups %s exactly without BigInt locale support", (amountKrw, expected) => {
  vi.spyOn(BigInt.prototype, "toLocaleString").mockImplementation(function (
    this: bigint,
  ) {
    return this.toString();
  });
  const row: Transaction = {
    id: "11111111-1111-4111-8111-111111111111",
    accountId: null,
    categoryId: null,
    kind: "expense",
    amountKrw,
    occurredOn: "2026-11-04",
    memo: null,
    counterpartyName: "가상상점",
    transferId: null,
    version: 1,
    deletedAt: null,
    createdAt: "2026-11-04T00:00:00.000Z",
    updatedAt: "2026-11-04T00:00:00.000Z",
  };
  expect(transactionLabel(row).amount).toBe(expected);
});
