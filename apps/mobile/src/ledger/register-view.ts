import type {
  LedgerSummary,
  LedgerSummaryQuery,
  TransactionListQuery,
} from "@account-book/contracts";
import type { SearchFilters } from "./transaction-filters";
export type RegisterKind = "all" | "income" | "expense";
type Review = "all" | NonNullable<TransactionListQuery["review"]>;
/** Only the full server aggregation is a daily total. A cursor page is not. */
export function registerSummaryQuery(
  scope: SearchFilters,
  kind: RegisterKind,
  review: Review,
): LedgerSummaryQuery | null {
  if (kind !== "all" || review !== "all") return null;
  const span =
    scope.from && scope.to
      ? (Date.parse(scope.to) - Date.parse(scope.from)) / 86_400_000 + 1
      : Infinity;
  return { ...scope, groupBy: span <= 366 ? "day" : "none" };
}
export function dayCashflow(
  summary: LedgerSummary | null | undefined,
  day: string,
) {
  if (!summary) return summary;
  if (summary.groupBy !== "day") return undefined;
  const totals = summary.buckets.find((b) => b.key === day)?.totals;
  return {
    incomeKrw: totals?.incomeKrw ?? 0,
    expenseKrw: totals?.expenseKrw ?? 0,
  };
}
const iso = (date: Date) => date.toISOString().slice(0, 10);
export function ledgerToday(zone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"]
    .map((key) => parts.find((p) => p.type === key)!.value)
    .join("-");
}
export function monthRange(anchor: string, by = 0) {
  const date = new Date(anchor.slice(0, 7) + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + by);
  const from = iso(date);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return { from, to: iso(date) };
}
export function calendarAnchorFor(
  scope: SearchFilters,
  zone?: string,
  now?: Date,
) {
  return scope.from ?? scope.to ?? (zone ? ledgerToday(zone, now) : null);
}
export function calendarScope(scope: SearchFilters, anchor: string | null) {
  if (!anchor) return null;
  const month = monthRange(anchor);
  const from = scope.from && scope.from > month.from ? scope.from : month.from;
  const to = scope.to && scope.to < month.to ? scope.to : month.to;
  return from <= to ? { ...scope, from, to } : null;
}
export function calendarWeeks(anchor: string) {
  const range = monthRange(anchor);
  const cells: (string | null)[] = Array(
    new Date(range.from + "T00:00:00Z").getUTCDay(),
  ).fill(null);
  for (let d = 1; d <= Number(range.to.slice(-2)); d++)
    cells.push(range.from.slice(0, 8) + String(d).padStart(2, "0"));
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) =>
    cells.slice(i * 7, i * 7 + 7),
  );
}
export function selectedCalendarDay(scope: SearchFilters, day: string) {
  return (!scope.from || day >= scope.from) && (!scope.to || day <= scope.to);
}
export function listQuery(
  scope: SearchFilters,
  kind: RegisterKind,
  review: Review,
  day: string | null,
): TransactionListQuery {
  return {
    ...scope,
    ...(day ? { from: day, to: day } : {}),
    ...(kind === "all" ? {} : { type: kind }),
    ...(review === "all" ? {} : { review }),
  };
}
