import type {
  ClassificationRule,
  ClassificationPreview,
  TransactionTimeSnapshot,
} from "@account-book/contracts";
export type ClassificationSample = {
  kind: string;
  amountKrw: number;
  counterpartyName: string | null;
  accountId: string | null;
  sourceApp: string | null;
  time: TransactionTimeSnapshot | undefined;
};
/** 상대명은 퍼지/부분 일치가 아닌 사용자가 지정한 문자열만 일치한다. 시간 조건은 거주 장부 시간대, 자정 넘김은 시작 요일이다. */
export function ruleMatches(
  rule: ClassificationRule,
  value: ClassificationSample,
): boolean {
  if (
    !rule.enabled ||
    rule.kind !== value.kind ||
    value.counterpartyName === null ||
    !rule.counterparties.includes(value.counterpartyName)
  )
    return false;
  if (
    (rule.accountId !== null && rule.accountId !== value.accountId) ||
    (rule.sourceApp !== null && rule.sourceApp !== value.sourceApp)
  )
    return false;
  if (
    (rule.minAmount !== null && value.amountKrw < rule.minAmount) ||
    (rule.maxAmount !== null && value.amountKrw > rule.maxAmount)
  )
    return false;
  if (!rule.weekdays.length && rule.startTime === null) return true;
  const t = value.time;
  if (!t?.occurredAt || t.source === "device_received") return false;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: t.ledgerTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(t.occurredAt));
  const part = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "";
  const minute = `${part("hour")}:${part("minute")}`;
  let weekday = new Date(
    `${part("year")}-${part("month")}-${part("day")}T12:00:00Z`,
  ).getUTCDay();
  if (rule.startTime !== null && rule.endTime !== null) {
    if (rule.startTime < rule.endTime) {
      if (minute < rule.startTime || minute >= rule.endTime) return false;
    } else {
      if (minute < rule.startTime && minute >= rule.endTime) return false;
      if (minute < rule.endTime) weekday = (weekday + 6) % 7;
    }
  }
  return !rule.weekdays.length || rule.weekdays.includes(weekday);
}
/** 서로 다른 분류가 동시에 일치하면 우선순위를 추측하지 않는다. */
export function classify(
  rules: ClassificationRule[],
  value: ClassificationSample,
): ClassificationPreview {
  const matches = rules.filter((r) => ruleMatches(r, value));
  const categories = [...new Set(matches.map((r) => r.categoryId))];
  return {
    categoryId: categories.length === 1 ? categories[0]! : null,
    matchedRuleIds: matches.map((r) => r.id),
    outcome:
      categories.length > 1
        ? "conflict"
        : categories.length === 1
          ? "matched"
          : "no_match",
  };
}
