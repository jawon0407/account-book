import { describe, expect, it } from "vitest";
import {
  CreateTransferLinkInputSchema,
  CreatePurchaseGroupInputSchema,
  UpdatePurchaseGroupInputSchema,
  TransactionTrashPreviewSchema,
  RelationListQuerySchema,
  TrashListQuerySchema,
  PurchaseGroupSchema,
  PurchaseGroupListSchema,
  TransactionTrashListSchema,
} from "./ledger-relations.js";
const a = "11111111-1111-4111-8111-111111111111",
  b = "22222222-2222-4222-8222-222222222222";
const refs = [
  { id: a, expectedVersion: 1 },
  { id: b, expectedVersion: 2 },
];
describe("existing-transaction relation contracts", () => {
  it("accepts bounded UUID pages and rejects unknown, duplicate-shaped and unbounded queries", () => {
    expect(
      RelationListQuerySchema.parse({
        cursor: a,
        transactionId: b,
        limit: "50",
      }),
    ).toEqual({ cursor: a, transactionId: b, limit: 50 });
    for (const value of [
      { limit: 51 },
      { limit: 0 },
      { limit: "" },
      { limit: "1.5" },
      { limit: ["1", "2"] },
      { cursor: "../secret" },
      { userId: a },
    ])
      expect(RelationListQuerySchema.safeParse(value).success).toBe(false);
    expect(TrashListQuerySchema.safeParse({ transactionId: a }).success).toBe(
      false,
    );
    expect(TransactionTrashListSchema.safeParse({ items: [] }).success).toBe(
      false,
    );
  });
  it("keeps maximum purchase details below the 1 MiB response ceiling and summary pages small", () => {
    const stamp = "2026-11-11T00:00:00.000Z";
    const transactions = Array.from({ length: 100 }, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      kind: index < 50 ? "expense" : "income",
      accountId: a,
      categoryId: b,
      transferId: null,
      amountKrw: Number.MAX_SAFE_INTEGER,
      occurredOn: "2026-11-11",
      memo: "\u0001".repeat(500),
      counterpartyName: "\u0002".repeat(200),
      version: Number.MAX_SAFE_INTEGER,
      deletedAt: stamp,
      createdAt: stamp,
      updatedAt: stamp,
    }));
    const allocations = Array.from({ length: 500 }, (_, index) => ({
      expenseTransactionId: transactions[Math.floor(index / 50)]!.id,
      incomeTransactionId: transactions[50 + (index % 50)]!.id,
      amountKrw: Number.MAX_SAFE_INTEGER,
      component: "compensation",
    }));
    const group = PurchaseGroupSchema.parse({
      id: a,
      version: 1,
      title: "한".repeat(100),
      excessCompensationConfirmed: true,
      transactions,
      allocations,
    });
    expect(Buffer.byteLength(JSON.stringify(group), "utf8")).toBeLessThan(
      1024 * 1024,
    );
    const summary = {
      id: a,
      version: 1,
      title: group.title,
      excessCompensationConfirmed: true,
      transactionCount: 100,
      allocationCount: 500,
    };
    const page = PurchaseGroupListSchema.parse({
      items: Array.from({ length: 50 }, () => summary),
      nextCursor: a,
    });
    expect(Buffer.byteLength(JSON.stringify(page), "utf8")).toBeLessThan(
      64 * 1024,
    );
    expect(
      PurchaseGroupListSchema.safeParse({ items: [group], nextCursor: null })
        .success,
    ).toBe(false);
    expect(
      PurchaseGroupListSchema.safeParse({
        items: [...page.items, summary],
        nextCursor: a,
      }).success,
    ).toBe(false);
  });
  it("requires distinct existing endpoints, safe integer amounts, and exact versions", () => {
    const input = { expense: refs[0], income: refs[1], principalKrw: 100 };
    expect(CreateTransferLinkInputSchema.safeParse(input).success).toBe(true);
    for (const invalid of [
      { income: refs[0] },
      { principalKrw: 0 },
      { principalKrw: Number.MAX_SAFE_INTEGER + 1 },
      { accountId: a },
    ])
      expect(
        CreateTransferLinkInputSchema.safeParse({ ...input, ...invalid })
          .success,
      ).toBe(false);
  });
  it("bounds purchase members and allocations and supports optional compensation split", () => {
    const input = {
      title: " 구매 ",
      transactions: refs,
      allocations: [
        { expenseTransactionId: a, incomeTransactionId: b, amountKrw: 100 },
      ],
      excessCompensationConfirmed: false,
    };
    expect(CreatePurchaseGroupInputSchema.parse(input).title).toBe("구매");
    expect(
      CreatePurchaseGroupInputSchema.safeParse({
        ...input,
        transactions: [...refs, refs[0]],
      }).success,
    ).toBe(false);
    expect(
      CreatePurchaseGroupInputSchema.safeParse({
        ...input,
        allocations: [...input.allocations, ...input.allocations],
      }).success,
    ).toBe(false);
    expect(
      CreatePurchaseGroupInputSchema.safeParse({
        ...input,
        allocations: [
          { ...input.allocations[0], component: "refund" },
          { ...input.allocations[0], component: "compensation" },
        ],
      }).success,
    ).toBe(true);
    expect(
      CreatePurchaseGroupInputSchema.safeParse({
        ...input,
        allocations: [{ ...input.allocations[0], incomeTransactionId: a }],
      }).success,
    ).toBe(false);
    expect(
      UpdatePurchaseGroupInputSchema.safeParse({ ...input, expectedVersion: 1 })
        .success,
    ).toBe(false);
    expect(
      UpdatePurchaseGroupInputSchema.safeParse({
        ...input,
        expectedVersion: 1,
        previousTransactions: refs,
      }).success,
    ).toBe(true);
  });
  it("requires the root in an exact, unique deletion scope", () => {
    const input = { transactionId: a, transactions: refs, relation: null };
    expect(TransactionTrashPreviewSchema.safeParse(input).success).toBe(true);
    expect(
      TransactionTrashPreviewSchema.safeParse({
        ...input,
        transactions: [refs[1]],
      }).success,
    ).toBe(false);
    expect(
      TransactionTrashPreviewSchema.safeParse({ ...input, userId: a }).success,
    ).toBe(false);
  });
});
