import type { Account, TransactionTimeSnapshot } from "@account-book/contracts";

/** 같은 금액의 반복 거래를 구별하도록 시각의 출처·정밀도와 장부 계좌를 함께 표시한다. */
export function reviewEvidence(
  value: {
    occurredOn?: string | undefined;
    time?: TransactionTimeSnapshot | undefined;
    accountId: string | null;
  },
  accounts: Account[],
): string {
  const time = value.time;
  let clock = "시각 미확인";
  if (time?.occurredAt) {
    clock = new Intl.DateTimeFormat("ko-KR", {
      timeZone: time.ledgerTimeZone,
      hour: "2-digit",
      minute: "2-digit",
      ...(time.precision !== "minute" ? { second: "2-digit" } : {}),
      hourCycle: "h23",
    }).format(new Date(time.occurredAt));
  }
  const source =
    time?.source === "device_received"
      ? "수신 시각·추정"
      : time?.source === "notification"
        ? "알림 본문 시각"
        : time?.source === "user"
          ? "사용자 입력"
          : "시각 미확인";
  const account = value.accountId
    ? `${accounts.find((a) => a.id === value.accountId)?.name ?? "계좌명 확인 필요"} (장부 ID ${value.accountId.slice(-8)})`
    : "계좌 미지정";
  return `${time?.occurredOn ?? value.occurredOn ?? "날짜 미확인"} ${clock} · ${time?.ledgerTimeZone ?? "시간대 미확인"}\n${source} · ${account}`;
}
