import { LocalDateSchema, TransactionListQuerySchema, type TransactionListQuery } from "@account-book/contracts";
export type PeriodMode = "all" | "day" | "week" | "month" | "year" | "range";
export type FilterDraft = {
  accountIds: string[]; categoryIds: string[]; mode: PeriodMode;
  anchor: string; from: string; to: string;
  type: NonNullable<TransactionListQuery["type"]> | "";
  review: NonNullable<TransactionListQuery["review"]> | "";
};
export function ledgerToday(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find(p => p.type === type)?.value;
  return LocalDateSchema.parse(`${part("year")}-${part("month")}-${part("day")}`);
}
/** 하나의 기간만 전송하고 서버의 장부 날짜 필터를 사용한다. DST에 24시간을 더하지 않는다. */
export function filterQuery(draft: FilterDraft): TransactionListQuery {
  const query: TransactionListQuery = {
    ...(draft.accountIds.length ? { accountIds: draft.accountIds } : {}),
    ...(draft.categoryIds.length ? { categoryIds: draft.categoryIds } : {}),
    ...(draft.type ? { type: draft.type } : {}), ...(draft.review ? { review: draft.review } : {}),
  };
  const day = (date: Date) => date.toISOString().slice(0, 10);
  if (draft.mode === "range") { query.from = LocalDateSchema.parse(draft.from); query.to = LocalDateSchema.parse(draft.to); }
  else if (draft.mode !== "all") {
    const anchor = LocalDateSchema.parse(draft.anchor), date = new Date(`${anchor}T00:00:00Z`);
    if (draft.mode === "day") { query.from = anchor; query.to = anchor; }
    if (draft.mode === "week") { date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7)); query.from = day(date); date.setUTCDate(date.getUTCDate() + 6); query.to = day(date); }
    if (draft.mode === "month") { date.setUTCDate(1); query.from = day(date); date.setUTCMonth(date.getUTCMonth() + 1); date.setUTCDate(0); query.to = day(date); }
    if (draft.mode === "year") { query.from = `${anchor.slice(0, 4)}-01-01`; query.to = `${anchor.slice(0, 4)}-12-31`; }
  }
  return TransactionListQuerySchema.parse(query);
}
