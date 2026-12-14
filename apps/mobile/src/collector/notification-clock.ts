import { resolveLocalClock, type ManualLedgerTimeInput } from "@account-book/contracts";

/**
 * @param localTime KB 합성 파서의 최소 날짜 문자열. @param receivedAt 휴대폰 수신 UTC milliseconds.
 * 연도 없는 본문에 현재 연도를 넣지 않는다. 지원 프로필의 출처 시간대는 한국이며 기기/거주 설정과 무관하다.
 */
export function notificationClock(localTime: string, receivedAt: number): ManualLedgerTimeInput | undefined {
  const match = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}:\d{2})$/u.exec(localTime);
  if (!match || !Number.isSafeInteger(receivedAt) || receivedAt <= 0) return undefined;
  try {
    const time = resolveLocalClock(`${match[1]}-${match[2]}-${match[3]}`, match[4]!, "Asia/Seoul");
    // 분 정밀도의 시작보다 수신 시각이 앞이면 미래 거래로 확정하지 않는다.
    return Date.parse(time.occurredAt) <= receivedAt ? time : undefined;
  } catch { return undefined; }
}
