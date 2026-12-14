import { expect, it, vi } from "vitest";
import { listTransfers, listPurchases, listTrash } from "./relation-list.js";
import type { DbClient } from "../core/user-database.js";
const owner = "11111111-1111-4111-8111-111111111111";
const first = "22222222-2222-4222-8222-222222222222",
  second = "33333333-3333-4333-8333-333333333333";
const base = {
  id: first,
  version: "1",
  transaction_count: "100",
  allocation_count: "500",
  title: "한".repeat(100),
  excess_compensation_confirmed: false,
  expense_transaction_id: first,
  income_transaction_id: second,
  principal_krw: "100",
  fee_krw: "1",
  deleted_at: new Date("2026-11-11T00:00:00Z"),
  restore_until: new Date("2026-12-11T00:00:00Z"),
  transfer_link_id: null,
  purchase_group_id: first,
  relation_version: "2",
};

it.each([listTransfers, listPurchases, listTrash])(
  "bounds one owner-scoped SQL page and never expands transaction snapshots",
  async (list) => {
    const query = vi.fn(async () => ({
      rows: [base, { ...base, id: second }],
    }));
    const result = await list({ query } as unknown as DbClient, owner, {
      limit: 1,
      cursor: owner,
    });
    expect(result.items).toHaveLength(1);
    expect(result.nextCursor).toBe(first);
    expect(result.items[0]).not.toHaveProperty("transactions");
    expect(result.items[0]).not.toHaveProperty("allocations");
    expect(query).toHaveBeenCalledOnce();
    const [sql, values] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain("user_id=$1");
    expect(sql).toMatch(/id>\$2/);
    expect(sql).toMatch(/limit \$[34]/);
    expect(values[0]).toBe(owner);
    expect(values[1]).toBe(owner);
    expect(values.at(-1)).toBe(2);
  },
);
it.each([listTransfers, listPurchases])(
  "binds the initial transaction filter without scanning every relation",
  async (list) => {
    const query = vi.fn(async () => ({ rows: [] }));
    expect(
      await list({ query } as unknown as DbClient, owner, {
        transactionId: second,
      }),
    ).toEqual({ items: [], nextCursor: null });
    expect(query.mock.calls[0]).toEqual([
      expect.stringContaining("$3"),
      [owner, null, second, 21],
    ]);
  },
);
it.each([listTransfers, listPurchases, listTrash])(
  "rejects malformed cursors and excessive pages before any SQL",
  async (list) => {
    const query = vi.fn();
    for (const input of [
      { limit: 51 },
      { cursor: "other-user-secret" },
      { limit: 0 },
      { limit: 1.5 },
      { userId: second },
    ])
      await expect(
        list({ query } as unknown as DbClient, owner, input),
      ).rejects.toMatchObject({ status: 400 });
    expect(query).not.toHaveBeenCalled();
  },
);
it("does not fabricate a continuation after an exhausted page", async () => {
  const query = vi.fn(async () => ({ rows: [base] }));
  const result = await listTrash({ query } as unknown as DbClient, owner, {
    limit: 1,
  });
  expect(result.nextCursor).toBeNull();
  expect(result.items[0]).toMatchObject({
    transactionCount: 100,
    restoreUntil: "2026-12-11T00:00:00.000Z",
  });
  expect(query.mock.calls[0]![0]).toContain(
    "clock_timestamp()<b.deleted_at+interval '30 days'",
  );
});
