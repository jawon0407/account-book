import { LocalDateSchema, TransactionListQuerySchema, type TransactionListQuery } from "@account-book/contracts";

export type PeriodMode = "all" | "day" | "week" | "month" | "year" | "range";
export type SearchFilters = Pick<TransactionListQuery,"accountIds"|"categoryIds"|"from"|"to">;
export type FilterDraft = {accountIds:string[];categoryIds:string[];mode:PeriodMode;anchor:string;from:string;to:string};
const day=(date:Date)=>date.toISOString().slice(0,10);
/** 기간은 하나의 enum으로 표현해 직접 범위와 일/주/월/년이 동시에 전송되지 않게 한다. */
export function filterQuery(draft:FilterDraft): SearchFilters {
  const query:SearchFilters={...(draft.accountIds.length ? {accountIds:draft.accountIds} : {}),...(draft.categoryIds.length ? {categoryIds:draft.categoryIds} : {})};
  if(draft.mode==="range") {query.from=LocalDateSchema.parse(draft.from);query.to=LocalDateSchema.parse(draft.to);}
  else if(draft.mode!=="all") {
    const anchor=LocalDateSchema.parse(draft.anchor), date=new Date(`${anchor}T00:00:00Z`);
    if(draft.mode==="day") {query.from=anchor;query.to=anchor;}
    if(draft.mode==="week") {date.setUTCDate(date.getUTCDate()-((date.getUTCDay()+6)%7));query.from=day(date);date.setUTCDate(date.getUTCDate()+6);query.to=day(date);}
    if(draft.mode==="month") {date.setUTCDate(1);query.from=day(date);date.setUTCMonth(date.getUTCMonth()+1);date.setUTCDate(0);query.to=day(date);}
    if(draft.mode==="year") {query.from=`${anchor.slice(0,4)}-01-01`;query.to=`${anchor.slice(0,4)}-12-31`;}
  }
  return TransactionListQuerySchema.parse(query);
}
