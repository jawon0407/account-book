import { resolveLocalClock, UpdateTransactionInputSchema, type UpdateTransactionInput } from "@account-book/contracts";
export type TimeReviewDraft = { date: string; clock: string; zone: string; dateOnly: boolean };
/** @param version 조회 당시 거래 버전 @param draft 명시적 날짜/시각 선택. 금액·계좌·카테고리는 변경하지 않는다. */
export function buildTimeCorrection(version: number, draft: TimeReviewDraft): UpdateTransactionInput {
  return UpdateTransactionInputSchema.parse({ expectedVersion: version, ...(draft.dateOnly
    ? { occurredOn: draft.date, time: null }
    : { time: resolveLocalClock(draft.date, draft.clock, draft.zone) }) });
}
