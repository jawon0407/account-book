import { expect, it } from "vitest";
import { buildTimeCorrection } from "./transaction-time-review";
it("sends a versioned time-only patch without creating a new transaction", () => {
  expect(buildTimeCorrection(7, { date: "2026-11-03", clock: "23:58", zone: "Asia/Seoul", dateOnly: false })).toEqual({ expectedVersion: 7, time: { occurredAt: "2026-11-03T14:58:00.000Z", precision: "minute", sourceTimeZone: "Asia/Seoul" } });
});
it("allows date-only confirmation but validates the date", () => {
  expect(buildTimeCorrection(7, { date: "2026-11-03", clock: "", zone: "", dateOnly: true })).toEqual({ expectedVersion: 7, occurredOn: "2026-11-03", time: null });
  expect(() => buildTimeCorrection(7, { date: "2026-02-30", clock: "", zone: "", dateOnly: true })).toThrow();
});
