import { expect, it } from "vitest";
import type { Category, LedgerSummary } from "@account-book/contracts";
import * as model from "./dashboard-analysis-model";

const first = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";
const t = (incomeKrw: number, expenseKrw: number): LedgerSummary["totals"] => ({
  count: 1,
  incomeKrw,
  expenseKrw,
  netChangeKrw: incomeKrw - expenseKrw,
  transferInKrw: 0,
  transferOutKrw: 0,
  linkedReturnKrw: 0,
  compensationKrw: 0,
  incomeExcludingTransfersAndReturnsKrw: incomeKrw,
  expenseExcludingTransfersKrw: expenseKrw,
  netConsumptionKrw: expenseKrw,
  uncertainTimeCount: 0,
});
const summary: LedgerSummary = {
  groupBy: "category",
  totals: t(90, 100),
  buckets: [
    { key: first, totals: t(90, 0) },
    { key: second, totals: t(0, 75) },
    { key: "uncategorized", totals: t(0, 25) },
  ],
};
const categories: Category[] = [
  {
    id: second,
    name: "도서",
    kind: "expense",
    parentId: null,
    sortOrder: 1,
    version: 1,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  },
];
it("anchors today in the ledger zone and includes complete months and ISO weeks", () => {
  expect(
    model.ledgerToday("Asia/Seoul", Date.parse("2026-11-30T15:10:00Z")),
  ).toBe("2026-12-01");
  expect(model.analysisPeriod("2026-11-30", "month", -1)).toEqual({
    from: "2026-10-01",
    to: "2026-10-31",
    label: "2026년 10월",
  });
  expect(model.analysisPeriod("2026-12-31", "week", 0)).toEqual({
    from: "2026-12-28",
    to: "2027-01-03",
    label: "2026.12.28 – 2027.01.03",
  });
  expect(model.analysisPeriod("2028-02-29", "year", -1)).toEqual({
    from: "2027-01-01",
    to: "2027-12-31",
    label: "2027년",
  });
});
it("selects the direction's server amounts, including uncategorized cash flow", () => {
  expect(
    model
      .categoryDistribution(summary, categories, "expense")
      .map((x) => [x.label, x.amount, x.ratio]),
  ).toEqual([
    ["도서", 75, 0.75],
    ["미분류", 25, 0.25],
  ]);
  expect(
    model
      .categoryDistribution(summary, categories, "income")
      .map((x) => [x.amount, x.ratio]),
  ).toEqual([[90, 1]]);
  expect(
    model.categoryDistribution(
      { ...summary, totals: t(0, 0), buckets: [] },
      categories,
      "expense",
    ),
  ).toEqual([]);
});
it("uses exact bucket IDs (not parent-inclusive IDs) and covers native transfers for uncategorized cash", () => {
  const range = { from: "2026-10-01", to: "2026-10-31" };
  expect(model.detailQueries(range, second, "expense")).toEqual([
    { ...range, type: "expense", categoryId: second },
  ]);
  expect(model.detailQueries(range, "uncategorized", "income")).toEqual([
    { ...range, type: "income", review: "uncategorized" },
    { ...range, type: "transfer_in" },
  ]);
});
it("draws clockwise contiguous sectors, splits major slices, and handles one whole circle", () => {
  expect(model.pieSectors([0.75, 0.25])).toEqual([
    { index: 0, start: 0, sweep: 180 },
    { index: 0, start: 180, sweep: 90 },
    { index: 1, start: 270, sweep: 90 },
  ]);
  expect(model.pieSectors([1])).toEqual([
    { index: 0, start: 0, sweep: 180 },
    { index: 0, start: 180, sweep: 180 },
  ]);
  expect(model.pieSectors([])).toEqual([]);
});
