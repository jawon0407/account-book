import {
  LedgerSummaryQuerySchema,
  type Account,
  type Category,
  type LedgerSummary,
  type LedgerSummaryQuery,
} from "@account-book/contracts";
import type { SearchFilters } from "./transaction-filters";

export type SummaryGroup = LedgerSummary["groupBy"];
export const summaryGroupChoices: Array<{ id: SummaryGroup; name: string }> = [
  { id: "none", name: "전체 합계만" },
  { id: "day", name: "일별" },
  { id: "week", name: "주별 (월요일 시작)" },
  { id: "month", name: "월별" },
  { id: "year", name: "연도별" },
  { id: "account", name: "계좌별" },
  { id: "category", name: "카테고리별" },
];

/** 거래 검색과 같은 복수 선택·장부 날짜 계약을 사용한다. 금액을 클라이언트에서 합산하지 않는다. */
export function ledgerSummaryQuery(
  filters: SearchFilters,
  groupBy: SummaryGroup,
): LedgerSummaryQuery {
  return LedgerSummaryQuerySchema.parse({ ...filters, groupBy });
}

/** 안전 정수 응답의 표시만 담당한다. null(미설정/산출 불가)은 호출부가 따로 표시한다. */
export function formatLedgerKrw(value: number, showPositive = false): string {
  if (!Number.isSafeInteger(value)) throw new Error("INVALID_LEDGER_AMOUNT");
  const raw = String(value);
  const negative = raw.startsWith("-");
  const digits = (negative ? raw.slice(1) : raw).replace(
    /\B(?=(\d{3})+(?!\d))/gu,
    ",",
  );
  return `${negative ? "−" : showPositive && value > 0 ? "+" : ""}${digits}원`;
}

/** 식별자는 제목으로 노출하지 않는다. 조회한 본인 계좌/카테고리 이름으로 구간을 표시한다. */
export function summaryBucketLabel(
  group: SummaryGroup,
  key: string,
  accounts: Account[],
  categories: Category[],
): string {
  if (group === "account") {
    if (key === "unassigned") return "계좌 미지정";
    const account = accounts.find((row) => row.id === key);
    return account
      ? `${account.name}${account.archivedAt ? " (보관)" : ""}`
      : "현재 조회할 수 없는 계좌";
  }
  if (group === "category") {
    if (key === "uncategorized") return "미분류";
    const category = categories.find((row) => row.id === key);
    if (!category) return "현재 조회할 수 없는 카테고리";
    const parent = categories.find((row) => row.id === category.parentId);
    return `${parent ? `${parent.name} / ` : ""}${category.name}${category.archivedAt ? " (보관)" : ""}`;
  }
  return group === "week" ? `${key} 시작 주` : group === "none" ? "전체" : key;
}

/** 적용된 조건만 요약한다. 날짜는 기기 시간대가 아니라 거래에 저장된 장부 기준 날짜다. */
export function summaryFilterLabel(filters: SearchFilters): string {
  return [
    filters.from || filters.to
      ? `${filters.from ?? "처음"} ~ ${filters.to ?? "마지막"} (종료일 포함)`
      : "전체 기간",
    filters.accountIds?.length
      ? `계좌 ${filters.accountIds.length}개`
      : "모든 계좌",
    filters.categoryIds?.length
      ? `카테고리 ${filters.categoryIds.length}개`
      : "모든 카테고리",
  ].join(" · ");
}
