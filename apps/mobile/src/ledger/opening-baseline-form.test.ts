import { describe, expect, it } from "vitest";
import type { OpeningBaseline } from "@account-book/contracts";
import {
  clearOpeningBaselineInput,
  openingBaselineDraft,
  openingBaselineInput,
  parseOpeningAmount,
} from "./opening-baseline-form";

const now = "2026-11-11T12:00:00.000Z";
const baseline: OpeningBaseline = {
  accountId: "11111111-1111-4111-8111-111111111111",
  version: 7,
  amountKrw: -5000,
  referenceAt: "2026-10-01T00:12:34.567Z",
  referenceOn: "2026-10-01",
  timeZone: "Asia/Seoul",
  calculatedAt: now,
  recordedNetChangeKrw: 500,
  recordedBalanceKrw: -4500,
  uncertainTransactionCount: 0,
  estimatedTransactionCount: 0,
  legacyOpeningBalance: false,
};
const draft = openingBaselineDraft(baseline, "UTC", now);

describe("opening baseline form", () => {
  it.each([
    "",
    " ",
    "1.1",
    "1e3",
    "1,000",
    "NaN",
    "Infinity",
    "9007199254740992",
    "-9007199254740992",
  ])(
    "rejects non-integer or unsafe %j without coercing it to zero",
    (value) => {
      expect(() => parseOpeningAmount(value)).toThrow();
    },
  );
  it.each([
    ["0", 0],
    ["-0", 0],
    ["+1500", 1500],
    ["-30000", -30000],
    ["9007199254740991", Number.MAX_SAFE_INTEGER],
    ["-9007199254740991", Number.MIN_SAFE_INTEGER],
  ] as const)("accepts signed KRW %s", (input, expected) => {
    expect(parseOpeningAmount(input)).toBe(expected);
  });
  it("keeps the original UTC seconds, milliseconds and zone when only amount changes", () => {
    expect(draft).toMatchObject({
      date: "2026-10-01",
      clock: "09:12",
      timeZone: "Asia/Seoul",
      changeTime: false,
    });
    expect(
      openingBaselineInput(
        baseline,
        { ...draft, amount: "0", date: "bad", clock: "bad", timeZone: "bad" },
        now,
      ),
    ).toEqual({
      expectedVersion: 7,
      amountKrw: 0,
      referenceAt: baseline.referenceAt,
      timeZone: baseline.timeZone,
    });
  });
  it("only resets seconds when the user explicitly edits the reference time", () => {
    expect(
      openingBaselineInput(baseline, { ...draft, changeTime: true }, now)
        .referenceAt,
    ).toBe("2026-10-01T00:12:00.000Z");
  });
  it("initializes unset values as blank rather than zero and uses the profile zone", () => {
    const unset = {
      ...baseline,
      amountKrw: null,
      referenceAt: null,
      referenceOn: null,
      timeZone: null,
      version: 0,
    };
    expect(openingBaselineDraft(unset, "America/New_York", now)).toEqual({
      amount: "",
      changeTime: true,
      date: "2026-11-11",
      clock: "07:00",
      timeZone: "America/New_York",
    });
    expect(() =>
      openingBaselineInput(unset, openingBaselineDraft(unset, "UTC", now), now),
    ).toThrow();
  });
  it("clears all baseline fields with the expected version without creating a zero balance", () => {
    expect(clearOpeningBaselineInput(baseline)).toEqual({
      expectedVersion: 7,
      amountKrw: null,
      referenceAt: null,
      timeZone: null,
    });
  });
  it.each([
    ["2026-03-08", "02:30", "America/New_York"],
    ["2026-11-01", "01:30", "America/New_York"],
    ["2026-02-30", "12:00", "Asia/Seoul"],
    ["2026-10-01", "25:00", "Asia/Seoul"],
    ["2026-10-01", "12:00", "bad/zone"],
  ])(
    "rejects nonexistent, duplicated, or invalid wall time %s %s %s",
    (date, clock, timeZone) => {
      expect(() =>
        openingBaselineInput(
          baseline,
          { ...draft, changeTime: true, date, clock, timeZone },
          now,
        ),
      ).toThrow();
    },
  );
  it("rejects future references, including an unchanged future baseline", () => {
    expect(() =>
      openingBaselineInput(
        baseline,
        {
          ...draft,
          changeTime: true,
          date: "2026-11-12",
          clock: "00:00",
          timeZone: "UTC",
        },
        now,
      ),
    ).toThrow(/미래/u);
    expect(() =>
      openingBaselineInput(
        { ...baseline, referenceAt: "2026-11-12T00:00:00.000Z" },
        draft,
        now,
      ),
    ).toThrow(/미래/u);
  });
  it("blocks both editing and clearing legacy opening-balance transactions", () => {
    const legacy = { ...baseline, legacyOpeningBalance: true };
    expect(() => openingBaselineInput(legacy, draft, now)).toThrow(
      /이전 방식/u,
    );
    expect(() => clearOpeningBaselineInput(legacy)).toThrow(/이전 방식/u);
  });
});
