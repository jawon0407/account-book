import { describe, expect, it, vi } from "vitest";
import type { DbClient, UserDatabase } from "../core/user-database.js";
import { LedgerSummaryRepository } from "./ledger-summary.repository.js";

const user = "11111111-1111-4111-8111-111111111111";
const account = "22222222-2222-4222-8222-222222222222";
const category = "33333333-3333-4333-8333-333333333333";
const empty = { count: "0", income: "0", expense: "0", transfer_in: "0", transfer_out: "0", returned: "0", compensated: "0", uncertain: "0" };

/** Query results stand in for PostgreSQL numeric aggregates; repository arithmetic and contracts remain real. */
function setup(rows: Array<Record<string, string>>) {
  const query = vi.fn<(sql: string, parameters: unknown[]) => Promise<{ rows: Array<Record<string, string>> }>>(async () => ({ rows }));
  const run = async <T>(_user: string, operation: (client: DbClient) => Promise<T>) => operation({ query } as unknown as DbClient);
  return { query, repository: new LedgerSummaryRepository({ run } as unknown as UserDatabase) };
}

describe("ledger summary net consumption", () => {
  it("subtracts cross-month returns once in both overall and receipt-month totals without subtracting compensation", async () => {
    const s = setup([
      { ...empty, count: "3", income: "250", expense: "200", returned: "200", compensated: "50" },
      { ...empty, bucket: "2026-10", count: "2", expense: "200" },
      { ...empty, bucket: "2026-11", count: "1", income: "250", returned: "200", compensated: "50" },
    ]);
    const result = await s.repository.get(user, { groupBy: "month" });
    expect(result.totals).toMatchObject({ incomeKrw: 250, expenseKrw: 200, netChangeKrw: 50, linkedReturnKrw: 200, compensationKrw: 50, netConsumptionKrw: 0 });
    expect(result.buckets.map(bucket => [bucket.key, bucket.totals.netConsumptionKrw])).toEqual([["2026-10", 200], ["2026-11", -200]]);
  });
  it("retains transfer fees and passes the same account/category/date filters to the aggregate query", async () => {
    const s = setup([{ ...empty, count: "2", income: "10000", expense: "10500", transfer_in: "10000", transfer_out: "10000" }]);
    const result = await s.repository.get(user, { groupBy: "none", from: "2026-10-01", to: "2026-11-01", accountIds: [account], categoryIds: [category] });
    expect(result.totals).toMatchObject({ netChangeKrw: -500, incomeKrw: 10000, expenseKrw: 10500, netConsumptionKrw: 500 });
    expect(s.query.mock.calls[0]?.[1]).toEqual([user, "2026-10-01", "2026-11-01", [account], [category]]);
    expect(result.buckets).toEqual([]);
  });
});
