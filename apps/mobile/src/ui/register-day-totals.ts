import type { LedgerSummary, Transaction } from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import type { SearchFilters } from "../ledger/transaction-filters";

export type RegisterDayTotals = Readonly<Record<string, LedgerSummary | null>>;

/** Long/unbounded periods have no daily buckets. Batch the page's missing dates by month,
 * so the server returns complete daily totals with bounded ranges and no query per row. */
export async function prepareRegisterDays(
  manager: SessionManager,
  selection: SearchFilters,
  rows: readonly Transaction[],
  known: RegisterDayTotals,
): Promise<RegisterDayTotals> {
  const missing = [...new Set(rows.map((row) => row.occurredOn))]
    .filter((date) => !(date in known))
    .sort();
  const months = new Map<string, string[]>();
  for (const day of missing) {
    const month = day.slice(0, 7);
    const group = months.get(month);
    if (group) group.push(day);
    else months.set(month, [day]);
  }
  const prepared = { ...known };
  await Promise.all(
    [...months.values()].map(async (days) => {
      const data = await manager
        .ledgerSummary({
          ...selection,
          from: days[0]!,
          to: days[days.length - 1]!,
          groupBy: "day",
        })
        .catch(() => null);
      for (const day of days) prepared[day] = data;
    }),
  );
  return prepared;
}
