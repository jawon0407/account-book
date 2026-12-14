import { expect, it } from "vitest";
import { resolveLocalClock } from "./local-clock.js";

it("converts an explicit Korean calendar minute without using the machine zone", () => {
  expect(resolveLocalClock("2026-12-31", "23:58", "Asia/Seoul")).toEqual({ occurredAt: "2026-12-31T14:58:00.000Z", precision: "minute", sourceTimeZone: "Asia/Seoul" });
});
it.each([
  ["2026-02-29", "10:00", "Asia/Seoul"], ["2026-11-03", "25:00", "Asia/Seoul"],
  ["2026-03-08", "02:30", "America/New_York"], ["2026-11-01", "01:30", "America/New_York"],
  ["2026-11-03", "10:00", "KST"],
])("rejects invalid or ambiguous local clock %s %s %s", (date, clock, zone) => {
  expect(() => resolveLocalClock(date, clock, zone)).toThrow();
});
