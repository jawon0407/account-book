import type { Transaction } from "@account-book/contracts";

/** 서버에서 불러온 행만 판단한다. 한 거래에 확인 사유가 여러 개여도 한 건이다. */
function reviewReasons(row: Transaction) {
  const cash = row.kind === "income" || row.kind === "expense";
  const reasons: string[] = [];
  if (row.time?.source === "device_received") reasons.push("시각 확인 필요");
  if (row.accountId === null) reasons.push(row.accountResolution === "ambiguous"
    ? "계좌 연결 충돌 — 확인 필요" : row.accountResolution === "archived"
    ? "보관된 계좌 연결 — 확인 필요" : "계좌 미지정");
  if (cash && row.categoryId === null) reasons.push("미분류");
  if (cash && !row.counterpartyName) reasons.push("거래 상대 미확인");
  return reasons;
}
export function visibleReviewCount(rows: readonly Transaction[]) {
  return new Set(rows.filter(row => !row.deletedAt && reviewReasons(row).length > 0).map(row => row.id)).size;
}

/** @param row 서버 거래. 원화 정수를 문자열로 묶어 런타임의 BigInt 로케일 지원에 의존하지 않는다. */
export function transactionLabel(row: Transaction) {
  const income =
    row.kind === "income" ||
    row.kind === "transfer_in" ||
    (row.kind === "opening_balance" && row.direction === "asset");
  const kind =
    row.kind === "income"
      ? "수입"
      : row.kind === "expense"
        ? "지출"
        : row.kind === "opening_balance"
          ? "시작 잔액"
          : "계좌 이체";
  // Some Android runtimes do not group BigInt digits through Intl.
  const groupedAmount = BigInt(row.amountKrw).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return {
    title: row.counterpartyName ?? "거래 상대 미확인",
    amount: `${income ? "+" : "−"}${groupedAmount}원`,
    detail: [row.occurredOn, displayClock(row), kind]
      .filter(Boolean)
      .join(" · "),
    unassigned: reviewReasons(row).join(" · "),
  };
}
/** @param row 저장 당시의 장부 시간대로만 표시한다. 기기 현재 시간대와 초를 추측하지 않는다. */
function displayClock(row: Transaction): string | null {
  if (!row.time?.occurredAt || !row.time.ledgerTimeZone) return null;
  const clock = new Intl.DateTimeFormat("ko-KR", {
    timeZone: row.time.ledgerTimeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(row.time.occurredAt));
  return row.time.source === "device_received"
    ? "수신 시각 " + clock + " (확인 필요)"
    : clock;
}
/** @param previous 표시 중인 페이지. @param next 다음 페이지. 중첩 ID는 최초 행을 유지한다. */
export function mergePage(
  previous: Transaction[],
  next: Transaction[],
): Transaction[] {
  const seen = new Set(previous.map((row) => row.id));
  return [
    ...previous,
    ...next.filter((row) => {
      if (seen.has(row.id)) return false;
      seen.add(row.id);
      return true;
    }),
  ];
}
