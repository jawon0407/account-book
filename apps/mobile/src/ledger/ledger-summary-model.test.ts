import { describe, expect, it } from "vitest";
import type { Account, Category } from "@account-book/contracts";
import {
  formatLedgerKrw,
  ledgerSummaryQuery,
  summaryBucketLabel,
  summaryFilterLabel,
  summaryGroupChoices,
} from "./ledger-summary-model";
import { filterQuery } from "./transaction-filters";

const first = "11111111-1111-4111-8111-111111111111",
  second = "22222222-2222-4222-8222-222222222222";
const at = "2026-11-11T00:00:00.000Z";
const account: Account = {
  id: first,
  kind: "bank",
  name: "생활비",
  currentBalanceKrw: 50,
  version: 1,
  createdAt: at,
  updatedAt: at,
  archivedAt: at,
};
const parent: Category = {
  id: first,
  name: "식비",
  kind: "expense",
  sortOrder: 0,
  version: 1,
  createdAt: at,
  updatedAt: at,
  archivedAt: null,
  parentId: null,
};
const child: Category = {
  ...parent,
  id: second,
  name: "외식",
  parentId: first,
  archivedAt: at,
};

describe("ledger summary presentation", () => {
  it("reuses multiple account/category and inclusive period filters without single-filter precedence", () => {
    const filters = filterQuery({
      accountIds: [second, first],
      categoryIds: [first],
      mode: "week",
      anchor: "2026-11-01",
      from: "",
      to: "",
    });
    expect(ledgerSummaryQuery(filters, "day")).toEqual({
      accountIds: [first, second],
      categoryIds: [first],
      from: "2026-10-26",
      to: "2026-11-01",
      groupBy: "day",
    });
  });
  it.each(summaryGroupChoices)("supports $id grouping", ({ id }) => {
    expect(ledgerSummaryQuery({}, id)).toEqual({ groupBy: id });
  });
  it("rejects invalid date ranges and duplicate IDs", () => {
    expect(() =>
      ledgerSummaryQuery({ from: "2026-11-12", to: "2026-11-11" }, "month"),
    ).toThrow();
    expect(() =>
      ledgerSummaryQuery({ accountIds: [first, first] }, "account"),
    ).toThrow();
  });
  it.each([
    [0, "0원"],
    [5000, "5,000원"],
    [-5000, "−5,000원"],
    [Number.MAX_SAFE_INTEGER, "9,007,199,254,740,991원"],
    [Number.MIN_SAFE_INTEGER, "−9,007,199,254,740,991원"],
  ] as const)(
    "formats the server amount %s without arithmetic",
    (value, expected) => {
      expect(formatLedgerKrw(value)).toBe(expected);
    },
  );
  it("shows a positive sign only when requested and rejects unsafe numeric responses", () => {
    expect(formatLedgerKrw(50, true)).toBe("+50원");
    expect(formatLedgerKrw(0, true)).toBe("0원");
    expect(() => formatLedgerKrw(Number.MAX_SAFE_INTEGER + 1)).toThrow();
  });
  it("uses lookup names and never exposes unmatched account/category identifiers", () => {
    expect(summaryBucketLabel("account", first, [account], [])).toBe(
      "생활비 (보관)",
    );
    expect(summaryBucketLabel("category", second, [], [parent, child])).toBe(
      "식비 / 외식 (보관)",
    );
    expect(summaryBucketLabel("account", second, [], [])).toBe(
      "현재 조회할 수 없는 계좌",
    );
    expect(summaryBucketLabel("category", second, [], [])).toBe(
      "현재 조회할 수 없는 카테고리",
    );
    expect(summaryBucketLabel("account", "unassigned", [], [])).toBe(
      "계좌 미지정",
    );
    expect(summaryBucketLabel("category", "uncategorized", [], [])).toBe(
      "미분류",
    );
    expect(summaryBucketLabel("week", "2026-11-09", [], [])).toBe(
      "2026-11-09 시작 주",
    );
  });
  it("describes only applied filters and makes an open-ended date boundary explicit", () => {
    expect(summaryFilterLabel({})).toBe(
      "전체 기간 · 모든 계좌 · 모든 카테고리",
    );
    expect(
      summaryFilterLabel({
        from: "2026-11-01",
        accountIds: [first, second],
        categoryIds: [first],
      }),
    ).toBe("2026-11-01 ~ 마지막 (종료일 포함) · 계좌 2개 · 카테고리 1개");
  });
});
