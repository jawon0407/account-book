import { describe, expect, it } from "vitest";
import {
  comparisonDates,
  dailyCurve,
  monthBarComparison,
  profileNicknameUpdate,
} from "./dashboard-home-model";

describe("home ledger month comparison", () => {
  it("uses one shared zero baseline and calculates the change relative to the previous whole month", () => {
    expect(monthBarComparison(800, 600)).toEqual({
      previousRatio: 1,
      currentRatio: 0.75,
      delta: -200,
      changePercent: -25,
      ceiling: 800,
    });
    expect(monthBarComparison(0, 0)).toMatchObject({
      previousRatio: 0,
      currentRatio: 0,
      changePercent: null,
    });
    expect(monthBarComparison(0, 450)).toMatchObject({
      previousRatio: 0,
      currentRatio: 0.9,
      changePercent: null,
      ceiling: 500,
    });
  });
  it("uses the ledger timezone and the previous month's actual last day", () => {
    const seoul = comparisonDates("Asia/Seoul", "2026-10-31T15:10:00Z");
    expect(seoul).toEqual({
      today: "2026-11-01",
      current: { from: "2026-11-01", to: "2026-11-30" },
      previous: { from: "2026-10-01", to: "2026-10-31" },
    });
    expect(
      comparisonDates("America/New_York", "2026-10-31T15:10:00Z").today,
    ).toBe("2026-10-31");
    expect(comparisonDates("UTC", "2028-03-01T12:00:00Z").previous.to).toBe(
      "2028-02-29",
    );
  });
  it("fills missing past days without inventing future values or dropping final-day income", () => {
    const previous = dailyCurve(
      { from: "2026-10-01", to: "2026-10-31" },
      [
        { key: "2026-10-30", totals: { incomeKrw: 40, expenseKrw: 20 } },
        { key: "2026-10-31", totals: { incomeKrw: 30, expenseKrw: 5 } },
      ],
      "incomeKrw",
    );
    expect(previous).toHaveLength(31);
    expect(previous.slice(-3)).toEqual([0, 40, 70]);
    expect(
      dailyCurve(
        { from: "2026-11-01", to: "2026-11-30" },
        [{ key: "2026-11-02", totals: { incomeKrw: 1, expenseKrw: 7 } }],
        "expenseKrw",
        "2026-11-03",
      ),
    ).toEqual([0, 7, 7]);
  });
  it("ties the nickname edit to the loaded profile's version; invalid drafts never become writes", () => {
    expect(profileNicknameUpdate("  봄  ", 9)).toEqual({
      nickname: "봄",
      expectedVersion: 9,
    });
    expect(profileNicknameUpdate(" ", 3)).toEqual({
      nickname: null,
      expectedVersion: 3,
    });
    expect(profileNicknameUpdate("가".repeat(51), 2)).toBeNull();
  });
});
