import { describe, expect, it } from "vitest";
import {
  calendarWeeks,
  calendarAnchorFor,
  calendarScope,
  ledgerToday,
  listQuery,
  monthRange,
  selectedCalendarDay,
} from "./register-view";

describe("Android register dates and scope", () => {
  it("does not guess a current calendar month for an unconfigured ledger; explicit dates still work", () => {
    expect(calendarAnchorFor({}, undefined)).toBeNull();
    expect(calendarAnchorFor({ to: "2026-12-11" }, undefined)).toBe(
      "2026-12-11",
    );
    expect(
      calendarAnchorFor(
        {},
        "America/New_York",
        new Date("2026-12-01T01:00:00Z"),
      ),
    ).toBe("2026-11-30");
  });
  it("intersects a partial month with its real filters instead of querying an unfiltered or reversed range", () => {
    const scope = {
      from: "2026-11-27",
      to: "2026-12-08",
      accountIds: ["a"],
      categoryIds: ["b"],
    };
    expect(calendarScope(scope, "2026-12-11")).toEqual({
      ...scope,
      from: "2026-12-01",
    });
    expect(calendarScope(scope, "2027-01-01")).toBeNull();
    expect(calendarScope(scope, null)).toBeNull();
  });
  it("chooses the accounting time zone at midnight, not UTC/device time", () => {
    expect(ledgerToday("Asia/Seoul", new Date("2026-11-30T15:05:00Z"))).toBe(
      "2026-12-01",
    );
    expect(
      ledgerToday("America/New_York", new Date("2026-11-30T15:05:00Z")),
    ).toBe("2026-11-30");
  });
  it("keeps the last day when navigating from a shorter month and crosses years", () => {
    expect(monthRange("2026-11-30", -1)).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(monthRange("2026-12-31", 1)).toEqual({
      from: "2027-01-01",
      to: "2027-01-31",
    });
  });
  it("builds a Sunday-first six-week month without duplicating dates and retains leap day", () => {
    const weeks = calendarWeeks("2026-08-04");
    expect(weeks).toHaveLength(6);
    expect(weeks[0]).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      "2026-08-01",
    ]);
    expect(weeks[5]).toEqual([
      "2026-08-30",
      "2026-08-31",
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(calendarWeeks("2028-02-12").flat()).toContain("2028-02-29");
  });
  it("drills down to an inclusive day without losing the account/category/kind/review selection", () => {
    const chosen = {
      from: "2026-12-01",
      to: "2026-12-31",
      accountIds: ["account"],
      categoryIds: ["category"],
    };
    expect(listQuery(chosen, "income", "time_review", "2026-12-10")).toEqual({
      ...chosen,
      from: "2026-12-10",
      to: "2026-12-10",
      type: "income",
      review: "time_review",
    });
    expect(listQuery({}, "all", "all", null)).toEqual({});
    expect(selectedCalendarDay(chosen, "2026-11-30")).toBe(false);
    expect(selectedCalendarDay(chosen, "2026-12-31")).toBe(true);
  });
});
