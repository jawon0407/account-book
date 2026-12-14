import { Temporal } from "@js-temporal/polyfill";
import {
  OpeningBaselineSaveSchema,
  SignedKrwBalanceSchema,
  type OpeningBaseline,
  type OpeningBaselineSave,
} from "@account-book/contracts";
import { resolveManualClock } from "./manual-time";

export type OpeningBaselineDraft = {
  amount: string;
  changeTime: boolean;
  date: string;
  clock: string;
  timeZone: string;
};

/** 원시 예외나 사용자 입력 대신 화면에서 바로 보여 줄 고정 안내만 보관한다. */
export class OpeningBaselineInputError extends Error {}

/** 기존 UTC 순간은 저장 모델에 남겨 두고, 편집용 분 단위 표시는 별도로 만든다. */
export function openingBaselineDraft(
  baseline: OpeningBaseline,
  defaultZone: string,
  now: string,
): OpeningBaselineDraft {
  const zone = baseline.timeZone ?? defaultZone;
  const local = Temporal.Instant.from(
    baseline.referenceAt ?? now,
  ).toZonedDateTimeISO(zone);
  return {
    amount: baseline.amountKrw === null ? "" : String(baseline.amountKrw),
    changeTime: baseline.referenceAt === null,
    date: local.toPlainDate().toString(),
    clock: `${String(local.hour).padStart(2, "0")}:${String(local.minute).padStart(2, "0")}`,
    timeZone: zone,
  };
}

/** 부호 있는 정수 원만 허용한다. 빈 입력·소수·지수·안전 정수 초과를 0으로 바꾸지 않는다. */
export function parseOpeningAmount(value: string): number {
  const text = value.trim();
  if (!/^[+-]?\d+$/u.test(text))
    throw new OpeningBaselineInputError(
      "시작 잔액을 원 단위 정수로 입력해 주세요. 미설정과 0원은 달라요.",
    );
  const result = SignedKrwBalanceSchema.safeParse(Number(text));
  if (!result.success)
    throw new OpeningBaselineInputError(
      "저장할 수 있는 원 단위 정수 범위를 확인해 주세요.",
    );
  return result.data === 0 ? 0 : result.data;
}

/** 금액만 수정하면 원래 초·밀리초를 보존한다. 새 기준 시각은 DST 중복/누락과 미래를 거부한다. */
export function openingBaselineInput(
  baseline: OpeningBaseline,
  draft: OpeningBaselineDraft,
  now: string,
): OpeningBaselineSave {
  if (baseline.legacyOpeningBalance)
    throw new OpeningBaselineInputError(
      "이전 방식의 시작 잔액 기록이 있어요. 이관 전에는 여기서 수정할 수 없어요.",
    );
  const amountKrw = parseOpeningAmount(draft.amount);
  let referenceAt = baseline.referenceAt;
  let timeZone = baseline.timeZone;
  if (draft.changeTime || referenceAt === null || timeZone === null) {
    let resolved;
    try {
      resolved = resolveManualClock(draft.date, draft.clock, draft.timeZone);
    } catch {
      throw new OpeningBaselineInputError(
        "날짜·시각·IANA 시간대를 확인해 주세요. 일광 절약 시간으로 건너뛴 시각은 사용할 수 없어요.",
      );
    }
    if (resolved.status === "ambiguous")
      throw new OpeningBaselineInputError(
        "일광 절약 시간 전환으로 두 번 나타나는 시각이에요. 겹치지 않는 다른 시각을 선택해 주세요.",
      );
    referenceAt = resolved.time.occurredAt;
    timeZone = draft.timeZone;
  }
  if (Date.parse(referenceAt) > Date.parse(now))
    throw new OpeningBaselineInputError(
      "미래 시각을 시작 잔액 기준으로 사용할 수 없어요.",
    );
  return OpeningBaselineSaveSchema.parse({
    expectedVersion: baseline.version,
    amountKrw,
    referenceAt,
    timeZone,
  });
}

/** 미설정 전환은 0원 저장과 구분하며 현재 버전으로만 수행한다. 거래는 삭제하지 않는다. */
export function clearOpeningBaselineInput(
  baseline: OpeningBaseline,
): OpeningBaselineSave {
  if (baseline.legacyOpeningBalance)
    throw new OpeningBaselineInputError(
      "이전 방식의 시작 잔액 기록은 여기서 해제할 수 없어요.",
    );
  return OpeningBaselineSaveSchema.parse({
    expectedVersion: baseline.version,
    amountKrw: null,
    referenceAt: null,
    timeZone: null,
  });
}
