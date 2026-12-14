import { expect, it, vi } from "vitest";
import { transactionLabel, mergePage, visibleReviewCount } from "./ledger-presentation";
import type { Transaction } from "@account-book/contracts";

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  accountId: null,
  categoryId: null,
  kind: "expense",
  amountKrw: 20000,
  occurredOn: "2026-10-16",
  memo: null,
  counterpartyName: "한일마트",
  transferId: null,
  version: 1,
  deletedAt: null,
  createdAt: "2026-10-16T00:00:00.000Z",
  updatedAt: "2026-10-16T00:00:00.000Z",
} satisfies Transaction;
it("counts distinct visible transactions, not reasons, and drops resolved or deleted rows", () => {
  const resolved = { ...row, accountId: row.id, categoryId: row.id };
  expect(visibleReviewCount([row, row, {...row, id:"other", deletedAt:row.updatedAt}])).toBe(1);
  expect(visibleReviewCount([resolved])).toBe(0);
  expect(visibleReviewCount([{...resolved, counterpartyName:null}])).toBe(1);
});
it("shows counterpart rather than invented category and marks unassigned", () => {
  expect(transactionLabel(row)).toEqual({
    title: "한일마트",
    amount: "−20,000원",
    detail: "2026-10-16 · 지출",
    unassigned: "계좌 미지정 · 미분류",
  });
});
it("does not confuse missing counterparty with empty transaction", () => {
  expect(
    transactionLabel({ ...row, counterpartyName: null, kind: "income" }),
  ).toMatchObject({
    title: "거래 상대 미확인",
    amount: "+20,000원",
    detail: "2026-10-16 · 수입",
  });
});
it("marks a receipt-time estimate until the same transaction is user-confirmed", () => {
  const time = { occurredOn: row.occurredOn, occurredAt: "2026-10-16T06:53:00.000Z", precision: "minute" as const,
    source: "device_received" as const, sourceTimeZone: null, ledgerTimeZone: "Asia/Seoul" };
  expect(transactionLabel({ ...row, time }).unassigned).toContain("시각 확인 필요");
  expect(transactionLabel({ ...row, time }).detail).toContain("15:53");
  expect(transactionLabel({ ...row, time: { ...time, source: "user" } }).unassigned).not.toContain("시각 확인 필요");
});
it("formats maximum safe contract amount without floating point precision loss", () => {
  expect(transactionLabel({ ...row, amountKrw: 9007199254740991 }).amount).toBe(
    "−9,007,199,254,740,991원",
  );
});
it("groups whole-won values and preserves each direction even when locale support is missing", () => {
  // Some Android runtimes return plain digits instead of locale-grouped BigInt output.
  const locale = vi
    .spyOn(BigInt.prototype, "toLocaleString")
    .mockImplementation(function (this: bigint) {
      return this.toString();
    });
  const transfer = { ...row, accountId: row.id, transferId: row.id };
  try {
    expect(transactionLabel(row).amount).toBe("−20,000원");
    expect(transactionLabel({ ...row, kind: "income" }).amount).toBe("+20,000원");
    expect(transactionLabel({ ...row, amountKrw: 999 }).amount).toBe("−999원");
    expect(transactionLabel({ ...transfer, kind: "transfer_in" }).amount).toBe("+20,000원");
    expect(transactionLabel({ ...transfer, kind: "transfer_out" }).amount).toBe("−20,000원");
    expect(transactionLabel({
      ...row, kind: "opening_balance", direction: "asset", accountId: row.id, amountKrw: 0,
    }).amount).toBe("+0원");
    expect(transactionLabel({ ...row, amountKrw: Number.MAX_SAFE_INTEGER }).amount).toBe(
      "−9,007,199,254,740,991원",
    );
  } finally {
    locale.mockRestore();
  }
});
it("deduplicates cursor overlap without sorting by invented timestamps", () => {
  expect(
    mergePage(
      [row],
      [row, { ...row, id: "22222222-2222-4222-8222-222222222222" }],
    ),
  ).toHaveLength(2);
});
