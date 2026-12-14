import { OpeningBaselineSaveSchema, resolveLocalClock, type OpeningBaseline, type OpeningBaselineSave } from "@account-book/contracts";
export type OpeningBalanceDraft = { enabled: boolean; amount: string; changeReference: boolean; date: string; clock: string; timeZone: string };
/** 이미 저장한 순간은 명시 변경 없이는 초/밀리초까지 보존한다. 미설정과 0원은 다른 값이다. */
export function openingBalanceInput(snapshot: OpeningBaseline, draft: OpeningBalanceDraft, now = Date.now()): OpeningBaselineSave {
  if (snapshot.legacyOpeningBalance) throw new Error("LEGACY_BASELINE_CONFLICT");
  if (!draft.enabled) return OpeningBaselineSaveSchema.parse({ expectedVersion: snapshot.version, amountKrw: null, referenceAt: null, timeZone: null });
  if (!/^-?\d+$/.test(draft.amount)) throw new Error("BASELINE_INTEGER_REQUIRED");
  const time = draft.changeReference || snapshot.referenceAt === null
    ? { referenceAt: resolveLocalClock(draft.date, draft.clock, draft.timeZone).occurredAt, timeZone: draft.timeZone }
    : { referenceAt: snapshot.referenceAt, timeZone: snapshot.timeZone };
  const value = OpeningBaselineSaveSchema.parse({ expectedVersion: snapshot.version, amountKrw: Number(draft.amount), ...time });
  if (Date.parse(value.referenceAt!) > now) throw new Error("BASELINE_FUTURE_REFERENCE");
  return value;
}
