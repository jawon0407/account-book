import { expect, it } from "vitest";
import { registerSummaryQuery, dayCashflow } from "./register-view";
import type { LedgerSummary } from "@account-book/contracts";

const amounts = (
  incomeKrw: number,
  expenseKrw: number,
): LedgerSummary["totals"] => ({
  incomeKrw,
  expenseKrw,
  netChangeKrw: incomeKrw - expenseKrw,
  count: 3,
  transferInKrw: 0,
  transferOutKrw: 0,
  linkedReturnKrw: 0,
  compensationKrw: 0,
  incomeExcludingTransfersAndReturnsKrw: incomeKrw,
  expenseExcludingTransfersKrw: expenseKrw,
  netConsumptionKrw: expenseKrw,
  uncertainTimeCount: 0,
});

it("asks the server for both daily totals over an explicit multi-month filter, irrespective of list pagination or device timezone", () => {
  const scope = {
    from: "2026-11-20",
    to: "2026-12-12",
    accountIds: ["a"],
    categoryIds: ["c"],
  };
  expect(registerSummaryQuery(scope, "all", "all")).toEqual({
    ...scope,
    groupBy: "day",
  });
  const date = "2026-12-04";
  const summary: LedgerSummary = {
    groupBy: "day",
    totals: amounts(7100, 1500),
    buckets: [{ key: date, totals: amounts(4500, 1000) }],
  };
  expect(dayCashflow(summary, date)).toEqual({
    incomeKrw: 4500,
    expenseKrw: 1000,
  });
  expect(dayCashflow(summary, "2026-12-05")).toEqual({
    incomeKrw: 0,
    expenseKrw: 0,
  });
  expect(dayCashflow(undefined, date)).toBeUndefined();
  expect(dayCashflow(null, date)).toBeNull();
});

it("never asks for a truncated unbounded day series or substitutes unfiltered sums for a review or type filter", () => {
  expect(registerSummaryQuery({}, "all", "all")).toEqual({ groupBy: "none" });
  expect(
    registerSummaryQuery({ from: "2024-01-01", to: "2024-12-31" }, "all", "all")
      ?.groupBy,
  ).toBe("day");
  expect(
    registerSummaryQuery({ from: "2024-01-01", to: "2025-01-01" }, "all", "all")
      ?.groupBy,
  ).toBe("none");
  expect(registerSummaryQuery({}, "expense", "all")).toBeNull();
  expect(registerSummaryQuery({}, "all", "uncategorized")).toBeNull();
});
