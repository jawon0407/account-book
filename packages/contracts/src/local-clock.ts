import { Temporal } from "@js-temporal/polyfill";
import { LocalDateSchema } from "./ledger-common.js";
import { LedgerTimeZoneSchema } from "./ledger-time.js";
import { ManualLedgerTimeInputSchema, type ManualLedgerTimeInput } from "./transaction-time.js";

/**
 * @param date 발생 지역의 YYYY-MM-DD. @param clock 24시간 HH:mm. @param zone 명시적 IANA 시간대.
 * @returns 분 정밀도 UTC. DST 중복/gap은 임의 선택·보정하지 않고 거절한다.
 */
export function resolveLocalClock(date: string, clock: string, zone: string): ManualLedgerTimeInput {
  if (!LocalDateSchema.safeParse(date).success || !/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(clock) || !LedgerTimeZoneSchema.safeParse(zone).success)
    throw new RangeError("TIME_INVALID");
  const plain = Temporal.PlainDateTime.from(`${date}T${clock}:00`, { overflow: "reject" });
  const zoned = plain.toZonedDateTime(zone, { disambiguation: "reject" });
  return ManualLedgerTimeInputSchema.parse({ occurredAt: zoned.toInstant().toString({ fractionalSecondDigits: 3 }), precision: "minute", sourceTimeZone: zone });
}
