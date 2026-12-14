import { Temporal } from "@js-temporal/polyfill";
import type {
  Category,
  LedgerSummary,
  TransactionListQuery,
} from "@account-book/contracts";
import { summaryBucketLabel } from "./ledger-summary-model";

export type AnalysisMode = "week" | "month" | "year";
export type FlowKind = "income" | "expense";
export const analysisPeriods: Record<AnalysisMode, string> = {
  week: "주간",
  month: "월간",
  year: "연간",
};

export function ledgerToday(zone: string, epoch = Date.now()) {
  return Temporal.Instant.fromEpochMilliseconds(epoch)
    .toZonedDateTimeISO(zone)
    .toPlainDate()
    .toString();
}

export function analysisPeriod(
  anchor: string,
  mode: AnalysisMode,
  offset: number,
) {
  const date = Temporal.PlainDate.from(anchor);
  const start =
    mode === "week"
      ? date.subtract({ days: date.dayOfWeek - 1 }).add({ weeks: offset })
      : mode === "month"
        ? date.with({ day: 1 }).add({ months: offset })
        : date.with({ month: 1, day: 1 }).add({ years: offset });
  const end =
    mode === "week"
      ? start.add({ days: 6 })
      : mode === "month"
        ? start.with({ day: start.daysInMonth })
        : start.with({ month: 12, day: 31 });
  const from = start.toString(),
    to = end.toString();
  const label =
    mode === "week"
      ? from.replace(/-/g, ".") + " – " + to.replace(/-/g, ".")
      : mode === "month"
        ? start.year + "년 " + start.month + "월"
        : start.year + "년";
  return { from, to, label };
}

export function categoryDistribution(
  summary: LedgerSummary,
  categories: Category[],
  kind: FlowKind,
) {
  const field = kind === "income" ? "incomeKrw" : "expenseKrw";
  const total = summary.totals[field];
  if (!total) return [];
  return summary.buckets
    .filter((row) => row.totals[field] > 0)
    .map((row) => ({
      key: row.key,
      label: summaryBucketLabel("category", row.key, [], categories),
      amount: row.totals[field],
      ratio: row.totals[field] / total,
    }))
    .sort(
      (a, b) => b.amount - a.amount || a.label.localeCompare(b.label, "ko"),
    );
}

// Summary buckets group by exact category_id. categoryIds would include descendants.
// Native transfer rows have null categories, but the 'uncategorized' review excludes them.
export function detailQueries(
  range: { from: string; to: string },
  key: string,
  kind: FlowKind,
): TransactionListQuery[] {
  const { from, to } = range;
  if (key !== "uncategorized")
    return [{ from, to, type: kind, categoryId: key }];
  return [
    { from, to, type: kind, review: "uncategorized" },
    { from, to, type: kind === "expense" ? "transfer_out" : "transfer_in" },
  ];
}

// Each wedge is the intersection of two half-disks. Two wedges cover any sector > 180°.
export function pieSectors(ratios: readonly number[]) {
  const parts: { index: number; start: number; sweep: number }[] = [];
  let start = 0;
  ratios.forEach((ratio, index) => {
    const sweep = Math.max(
      0,
      Math.min(
        360 - start,
        index === ratios.length - 1 ? 360 - start : ratio * 360,
      ),
    );
    if (sweep > 0) parts.push({ index, start, sweep: Math.min(180, sweep) });
    if (sweep > 180)
      parts.push({ index, start: start + 180, sweep: sweep - 180 });
    start += sweep;
  });
  return parts;
}
