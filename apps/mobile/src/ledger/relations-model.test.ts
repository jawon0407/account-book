import { describe, expect, it } from "vitest";
import type { PurchaseGroup, Transaction } from "@account-book/contracts";
import { ClientError } from "../api/client-error";
import {
  exactPreviewTransactions,
  purchaseAllocationDrafts,
  purchaseDraftInput,
  purchaseDraftTotals,
  relationWon,
  relationAmount,
  relationFailure,
  relationVersions,
  relationSessionMatches,
  transferDraftInput,
  type AllocationDraft,
  RelationPages,
  completeRelationPreview,
} from "./relations-model";

const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222",
  c = "33333333-3333-4333-8333-333333333333",
  d = "44444444-4444-4444-8444-444444444444";
const stamp = "2026-11-01T00:00:00.000Z";
const expense: Transaction = {
  id: a,
  kind: "expense",
  accountId: c,
  categoryId: null,
  amountKrw: 110,
  occurredOn: "2026-10-01",
  memo: null,
  counterpartyName: "합성 상점",
  transferId: null,
  version: 3,
  deletedAt: null,
  createdAt: stamp,
  updatedAt: stamp,
};
const income: Transaction = {
  ...expense,
  id: b,
  kind: "income",
  accountId: d,
  amountKrw: 100,
  occurredOn: "2026-11-01",
  version: 7,
};
const allocation: AllocationDraft = {
  expenseTransactionId: a,
  incomeTransactionId: b,
  amount: "100",
  component: null,
};
describe("mobile existing-ledger relationship drafts", () => {
  it("isolates a failed trash read from successful purchases and leaves the other tab independently usable", async () => {
    const page = new RelationPages({
      transfers: async () => ({ items: [], nextCursor: null }),
      purchases: async () => ({
        items: [
          {
            id: a,
            version: 1,
            title: "구매",
            transactionCount: 2,
            allocationCount: 1,
            excessCompensationConfirmed: false,
          },
        ],
        nextCursor: b,
      }),
      trash: async () => {
        throw new ClientError("LEDGER_SERVICE_UNAVAILABLE");
      },
    });
    await Promise.all([page.load("purchases"), page.load("trash")]);
    expect(page.snapshot().purchases.data?.items[0]?.title).toBe("구매");
    expect(page.snapshot().purchases.error).toBe("");
    expect(page.snapshot().purchases.busy).toBe(false);
    expect(page.snapshot().trash.error).not.toBe("");
    expect(page.snapshot().trash.busy).toBe(false);
    await page.load("transfers");
    expect(page.snapshot().transfers.data).toEqual({
      items: [],
      nextCursor: null,
    });
  });
  it("loads one filtered page per explicit action, bounds retained rows, and rejects repeated cursors", async () => {
    const requests: unknown[] = [];
    const page = new RelationPages(
      {
        transfers: async (q) => {
          requests.push(q);
          return { items: [], nextCursor: b };
        },
        purchases: async () => ({ items: [], nextCursor: null }),
        trash: async () => ({ items: [], nextCursor: null }),
      },
      a,
    );
    await page.load("transfers");
    expect(requests).toEqual([{ limit: 20, transactionId: a }]);
    await page.load("transfers", "next");
    expect(requests).toEqual([
      { limit: 20, transactionId: a },
      { limit: 20, cursor: b, transactionId: a },
    ]);
    expect(page.snapshot().transfers.error).toContain("반복");
    await page.load("transfers", "next");
    expect(requests).toHaveLength(2);
    await page.load("transfers", "previous");
    expect(page.snapshot().transfers.cursors).toEqual([undefined]);
  });
  it("drops a late page response after the owner workspace is reset", async () => {
    let resolve!: (value: { items: []; nextCursor: null }) => void;
    const page = new RelationPages({
      transfers: async () =>
        new Promise((done) => {
          resolve = done;
        }),
      purchases: async () => ({ items: [], nextCursor: null }),
      trash: async () => ({ items: [], nextCursor: null }),
    });
    const loading = page.load("transfers");
    page.reset();
    resolve({ items: [], nextCursor: null });
    await loading;
    expect(page.snapshot().transfers.data).toBeNull();
    expect(page.snapshot().transfers.busy).toBe(false);
  });
  it("fills deletion snapshots from one exact detail and preserves a stale displayed version as a conflict", async () => {
    let calls = 0;
    const read = {
      transfer: async () => {
        calls++;
        return { id: c, version: 1, transactions: [expense, income] };
      },
      purchase: async () => {
        throw new Error("wrong relation");
      },
    };
    const preview = {
      transactionId: a,
      transactions: relationVersions([expense, income]),
      relation: { id: c, kind: "transfer" as const, expectedVersion: 1 },
    };
    expect(await completeRelationPreview(preview, [expense], read)).toEqual([
      expense,
      income,
    ]);
    expect(calls).toBe(1);
    await expect(
      completeRelationPreview(preview, [{ ...expense, version: 2 }], read),
    ).rejects.toThrow("바뀌었어요");
    await expect(
      completeRelationPreview(
        { ...preview, relation: { ...preview.relation, expectedVersion: 2 } },
        [expense],
        read,
      ),
    ).rejects.toThrow("연결이 바뀌었어요");
  });
  it("never dispatches a stale confirmation under another account or a locked session", () => {
    expect(
      relationSessionMatches(
        { status: "ready", userId: a },
        { status: "ready", userId: a },
      ),
    ).toBe(true);
    expect(
      relationSessionMatches(
        { status: "ready", userId: a },
        { status: "ready", userId: b },
      ),
    ).toBe(false);
    expect(
      relationSessionMatches(
        { status: "ready", userId: a },
        { status: "verifying" },
      ),
    ).toBe(false);
    expect(
      relationSessionMatches(
        { status: "signed_out" },
        { status: "ready", userId: a },
      ),
    ).toBe(false);
  });
  it("uses original IDs/versions and does not modify amounts or dates for transfers", () => {
    expect(transferDraftInput(expense, income, "100")).toEqual({
      expense: { id: a, expectedVersion: 3 },
      income: { id: b, expectedVersion: 7 },
      principalKrw: 100,
    });
    expect(expense.amountKrw).toBe(110);
    expect(expense.occurredOn).toBe("2026-10-01");
  });
  it("requires real opposite movements from distinct assigned accounts", () => {
    for (const [out, into] of [
      [null, income],
      [expense, null],
      [income, expense],
      [{ ...expense, accountId: null }, income],
      [expense, { ...income, accountId: c }],
    ] as const)
      expect(() => transferDraftInput(out, into, "100")).toThrow();
    expect(() => transferDraftInput(expense, income, "99")).toThrow();
    expect(() =>
      transferDraftInput({ ...expense, amountKrw: 99 }, income, "100"),
    ).toThrow();
  });
  it.each([
    "",
    "-1",
    "0",
    "1.5",
    "1,000",
    "NaN",
    "9007199254740992",
    "1".repeat(10000),
  ])("rejects unsafe won input %s", (value) => {
    expect(() => relationAmount(value)).toThrow();
  });
  it("allows exact max-safe integer without rounding", () => {
    expect(relationAmount(String(Number.MAX_SAFE_INTEGER))).toBe(
      Number.MAX_SAFE_INTEGER,
    );
  });
  it("shows precise aggregate totals, per-income over-allocation and incomplete drafts", () => {
    const totals = purchaseDraftTotals(
      [expense, income],
      [
        { ...allocation, amount: "101" },
        { ...allocation, amount: "" },
      ],
    );
    expect(totals).toMatchObject({
      spent: 110n,
      allocated: 101n,
      incomplete: true,
    });
    expect(totals.incomes[0]?.remaining).toBe(-1n);
    expect(relationWon(18014398509481982n)).toBe("18,014,398,509,481,982원");
  });
  it("keeps the last compensation split incomplete until its original expense is selected", () => {
    const rows = [
      { ...expense, amountKrw: 20000 }, { ...expense, id: c, amountKrw: 10000 },
      { ...income, amountKrw: 5000 }, { ...income, id: d, amountKrw: 27000 },
    ];
    const splits: AllocationDraft[] = [
      { ...allocation, amount: "5000" },
      { ...allocation, incomeTransactionId: d, amount: "15000" },
      { ...allocation, expenseTransactionId: c, incomeTransactionId: d, amount: "10000" },
      { expenseTransactionId: null, incomeTransactionId: d, amount: "2000", component: "compensation" },
    ];
    expect(purchaseDraftTotals(rows, splits)).toMatchObject({ incomplete: true, allocated: 32000n });
    expect(() => purchaseDraftInput("합성 분할 구매", rows, splits, true)).toThrow("선택");
    splits[3] = { ...splits[3]!, expenseTransactionId: a };
    expect(purchaseDraftTotals(rows, splits)).toMatchObject({
      incomplete: false, incomes: [{ remaining: 0n }, { remaining: 0n }],
    });
    expect(() => purchaseDraftInput("합성 분할 구매", rows, splits, false)).toThrow("초과 보상");
    const saved = purchaseDraftInput("합성 분할 구매", rows, splits, true);
    expect(saved.allocations).toHaveLength(4);
    expect(saved.allocations[3]).toMatchObject({ amountKrw: 2000, component: "compensation" });
  });
  it("builds multiple allocations while retaining original transaction versions", () => {
    const e2 = { ...expense, id: c },
      i2 = { ...income, id: d };
    const input = purchaseDraftInput(
      " 분할 구매 ",
      [expense, e2, income, i2],
      [
        { ...allocation, amount: "50" },
        { ...allocation, expenseTransactionId: c, amount: "50" },
        { ...allocation, incomeTransactionId: d, amount: "100" },
      ],
      false,
    );
    expect(input.title).toBe("분할 구매");
    expect(input.allocations).toHaveLength(3);
    expect(input.transactions).toEqual(
      relationVersions([expense, e2, income, i2]),
    );
  });
  it("caps allocations per income instead of pooling unrelated deposits", () => {
    const otherIncome = { ...income, id: d, amountKrw: 500 };
    expect(() =>
      purchaseDraftInput(
        "구매",
        [expense, income, otherIncome],
        [{ ...allocation, amount: "101" }],
        true,
      ),
    ).toThrow("같은 입금");
  });
  it("requires explicit excess approval and retains optional principal/compensation split", () => {
    const refund = { ...income, amountKrw: 150 };
    expect(() =>
      purchaseDraftInput(
        "구매",
        [expense, refund],
        [{ ...allocation, amount: "150" }],
        false,
      ),
    ).toThrow("초과 보상");
    const input = purchaseDraftInput(
      "구매",
      [expense, refund],
      [
        { ...allocation, amount: "110", component: "refund" },
        { ...allocation, amount: "40", component: "compensation" },
      ],
      true,
    );
    expect(input.allocations.map((row) => row.component)).toEqual([
      "refund",
      "compensation",
    ]);
    expect(() =>
      purchaseDraftInput(
        "구매",
        [expense, income],
        [allocation, allocation],
        true,
      ),
    ).toThrow();
  });
  it("allows expense-only purchases, but refuses missing original expense and dangling allocation drafts", () => {
    expect(
      purchaseDraftInput("원지출", [expense], [], false).allocations,
    ).toEqual([]);
    expect(() => purchaseDraftInput("환불만", [income], [], false)).toThrow(
      "원래 지출",
    );
    expect(() =>
      purchaseDraftInput("지출", [expense], [allocation], false),
    ).toThrow("선택");
  });
  it("reads allocation drafts without reinterpreting unspecified components", () => {
    const group: PurchaseGroup = {
      id: c,
      version: 5,
      title: "구매",
      transactions: [expense, income],
      allocations: [
        { expenseTransactionId: a, incomeTransactionId: b, amountKrw: 100 },
      ],
      excessCompensationConfirmed: false,
    };
    expect(purchaseAllocationDrafts(group)).toEqual([allocation]);
  });
  it("requires every previewed member's exact displayed version; no partial or stale deletion scope", () => {
    const preview = {
      transactionId: a,
      transactions: relationVersions([expense, income]),
      relation: { kind: "purchase" as const, id: c, expectedVersion: 2 },
    };
    expect(
      exactPreviewTransactions(preview, [income, expense]).map((row) => row.id),
    ).toEqual([a, b]);
    expect(() => exactPreviewTransactions(preview, [expense])).toThrow();
    expect(() =>
      exactPreviewTransactions(preview, [expense, { ...income, version: 6 }]),
    ).toThrow();
    expect(() =>
      exactPreviewTransactions(preview, [
        expense,
        { ...income, deletedAt: stamp },
      ]),
    ).toThrow();
  });
  it("blocks uncertain/conflicted writes without exposing raw error or discarding user input", () => {
    expect(
      relationFailure(new ClientError("LEDGER_VERSION_CONFLICT", 409)),
    ).toMatchObject({ blocked: true });
    expect(relationFailure(new ClientError("NETWORK"))).toMatchObject({
      blocked: true,
    });
    expect(
      relationFailure(new ClientError("LEDGER_VALIDATION_FAILED", 400)),
    ).toMatchObject({ blocked: false });
    expect(
      relationFailure(new Error("private SQL payload")).message,
    ).not.toContain("private SQL payload");
  });
});
