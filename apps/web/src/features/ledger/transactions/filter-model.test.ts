import { expect, it } from "vitest";
import { filterQuery, ledgerToday, type FilterDraft } from "./filter-model.js";
const a = "11111111-1111-4111-8111-111111111111", b = "22222222-2222-4222-8222-222222222222";
const base: FilterDraft = { accountIds: [], categoryIds: [], mode: "all", anchor: "2026-11-11", from: "", to: "", type: "", review: "" };
it.each([
  ["day", "2026-11-11", "2026-11-11"],
  ["week", "2026-11-09", "2026-11-15"],
  ["month", "2026-11-01", "2026-11-30"],
  ["year", "2026-01-01", "2026-12-31"],
] as const)("normalizes %s without leaking a stale direct range", (mode, from, to) => {
  expect(filterQuery({ ...base, mode, from: "2020-01-01", to: "2020-02-01" })).toEqual({ from, to });
});
it("combines multi filters as arrays and never carries a cursor or single selector", () => {
  expect(filterQuery({ ...base, accountIds: [b, a], categoryIds: [b], review: "uncategorized" })).toEqual({ accountIds: [a, b], categoryIds: [b], review: "uncategorized" });
  expect(filterQuery(base)).toEqual({});
});
it("handles leap months and Monday weeks across a year boundary", () => {
  expect(filterQuery({ ...base, mode: "month", anchor: "2024-02-10" })).toEqual({ from: "2024-02-01", to: "2024-02-29" });
  expect(filterQuery({ ...base, mode: "week", anchor: "2027-01-01" })).toEqual({ from: "2026-12-28", to: "2027-01-03" });
});
it("rejects reversed, missing or invalid dates and over-limit choices", () => {
  for (const patch of [{ mode: "range", from: "2026-02-31", to: "2026-03-01" }, { mode: "range", from: "2026-02-10", to: "2026-02-01" }, { mode: "day", anchor: "" }, { accountIds: [a, a] }]) {
    expect(() => filterQuery({ ...base, ...patch } as FilterDraft)).toThrow();
  }
});
it("uses residence day rather than the browser day", () => {
  expect(ledgerToday("Asia/Seoul", new Date("2026-11-10T16:00:00Z"))).toBe("2026-11-11");
  expect(ledgerToday("America/Los_Angeles", new Date("2026-11-10T16:00:00Z"))).toBe("2026-11-10");
});
