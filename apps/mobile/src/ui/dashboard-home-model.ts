import { Temporal } from "@js-temporal/polyfill";
import {
  UpdateProfileInputSchema,
  type UpdateProfileInput,
} from "@account-book/contracts";

type Range = { from: string; to: string };
export type Metric = "incomeKrw" | "expenseKrw";
/** Both months share a zero baseline. A zero previous month has no defined growth rate. */
export function monthBarComparison(previous: number, current: number) {
  const peak = Math.max(previous, current, 1);
  const unit = 10 ** Math.floor(Math.log10(peak));
  const ceiling = Math.ceil(peak / unit) * unit;
  return {
    previousRatio: previous / ceiling,
    currentRatio: current / ceiling,
    delta: current - previous,
    changePercent:
      previous === 0
        ? null
        : Math.round(((current - previous) / previous) * 1000) / 10,
    ceiling,
  };
}
const rangeOfMonth = (start: Temporal.PlainDate): Range => ({
  from: start.toString(),
  to: start.with({ day: start.daysInMonth }).toString(),
});

export function comparisonDates(
  zone: string,
  instant: string = new Date().toISOString(),
) {
  const today = Temporal.Instant.from(instant)
    .toZonedDateTimeISO(zone)
    .toPlainDate();
  const start = today.with({ day: 1 });
  return {
    today: today.toString(),
    current: rangeOfMonth(start),
    previous: rangeOfMonth(start.subtract({ months: 1 })),
  };
}

/** A sparse, server-computed daily series. Missing past days carry forward; future days do not. */
export function dailyCurve(
  range: Range,
  rows: ReadonlyArray<{ key: string; totals: Record<Metric, number> }>,
  metric: Metric,
  through: string = range.to,
) {
  const values = new Map(rows.map((row) => [row.key, row.totals[metric]]));
  let sum = 0;
  const curve: number[] = [];
  for (
    let day = Temporal.PlainDate.from(range.from);
    day.toString() <= range.to && day.toString() <= through;
    day = day.add({ days: 1 })
  ) {
    sum += values.get(day.toString()) ?? 0;
    if (!Number.isSafeInteger(sum))
      throw new RangeError("INVALID_LEDGER_AMOUNT");
    curve.push(sum);
  }
  return curve;
}

export function profileNicknameUpdate(
  draft: string,
  expectedVersion: number,
): UpdateProfileInput | null {
  const result = UpdateProfileInputSchema.safeParse({
    nickname: draft.trim() || null,
    expectedVersion,
  });
  return result.success ? result.data : null;
}
