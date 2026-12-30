import { describe, expect, it } from "vitest";
import {
  NotificationIngestionInputSchema,
  NotificationReceiptSchema,
  SyntheticNotificationIngestionInputSchema,
} from "./notification-ingestion.js";

const eventId = "11111111-1111-4111-8111-111111111111";
const value = {
  eventId,
  collectorVersion: 1,
  consentVersion: 1,
  sourceApp: "com.kbstar.kbbank",
  parserVersion: "kb-v1",
  type: "expense",
  amountKrw: 20_000,
  counterpartyName: "합성 상점",
  receivedAt: "2026-11-02T01:00:00.000Z",
};

describe("minimal notification ingestion contract", () => {
  it.each([
    "com.kakao.talk",
    "com.samsung.android.messaging",
    "com.google.android.apps.messaging",
    "com.android.messaging",
    "com.android.mms",
    "com.kbstar.kbbank",
  ])("rejects real message-format ingestion from %s", (sourceApp) => {
    expect(NotificationIngestionInputSchema.safeParse({
      ...value, sourceApp, parserVersion: "financial-message-v1",
    }).success).toBe(false);
    if (sourceApp !== value.sourceApp) {
      expect(NotificationIngestionInputSchema.safeParse({
        ...value, sourceApp, parserVersion: "kb-v1",
      }).success).toBe(false);
    }
  });

  it("keeps the message-format ingestion fixture available to the shell", () => {
    expect(SyntheticNotificationIngestionInputSchema.safeParse({
      ...value, sourceApp: "com.android.shell", parserVersion: "financial-message-v1",
    }).success).toBe(true);
  });

  it("accepts unassigned income/expense without an account or category", () => {
    expect(NotificationIngestionInputSchema.parse(value)).toEqual(value);
    expect(
      NotificationIngestionInputSchema.parse({
        ...value,
        type: "income",
        counterpartyName: null,
      }),
    ).toMatchObject({ counterpartyName: null });
  });
  it("accepts only resolved UTC transaction time with honest precision", () => {
    const transactionTime = {
      occurredAt: "2026-11-02T00:59:00.000Z",
      precision: "minute",
      sourceTimeZone: "Asia/Seoul",
    };
    expect(
      NotificationIngestionInputSchema.parse({ ...value, transactionTime })
        .transactionTime,
    ).toEqual(transactionTime);
    expect(
      NotificationIngestionInputSchema.safeParse({
        ...value,
        transactionTime: {
          ...transactionTime,
          occurredAt: "2026-11-02T00:59:01.000Z",
        },
      }).success,
    ).toBe(false);
    expect(
      NotificationIngestionInputSchema.safeParse({
        ...value,
        transactionTime: { ...transactionTime, source: "user" },
      }).success,
    ).toBe(false);
  });
  it("accepts only minimized, source-bound payment instruments", () => {
    const toss = {
      ...value,
      sourceApp: "viva.republica.toss",
      parserVersion: "toss-v1",
    };
    expect(
      NotificationIngestionInputSchema.parse({
        ...value,
        paymentInstrument: "kb-check-card",
      }).paymentInstrument,
    ).toBe("kb-check-card");
    for (const paymentInstrument of ["kb-check-card", "toss-bank", "unknown"]) {
      expect(
        NotificationIngestionInputSchema.parse({ ...toss, paymentInstrument })
          .paymentInstrument,
      ).toBe(paymentInstrument);
    }
    for (const candidate of [
      { ...value, paymentInstrument: "toss-bank" },
      { ...toss, parserVersion: "kb-v1", paymentInstrument: "kb-check-card" },
      { ...toss, type: "income", paymentInstrument: "kb-check-card" },
      { ...toss, type: "income", paymentInstrument: "unknown" },
      { ...toss, paymentInstrument: "KB국민체크 0000000000000000" },
    ])
      expect(
        NotificationIngestionInputSchema.safeParse(candidate).success,
      ).toBe(false);
    const shell = { ...value, sourceApp: "com.android.shell" };
    expect(
      SyntheticNotificationIngestionInputSchema.safeParse(shell).success,
    ).toBe(true);
    expect(
      SyntheticNotificationIngestionInputSchema.safeParse({
        ...shell,
        paymentInstrument: "kb-check-card",
      }).success,
    ).toBe(false);
  });
  it.each([
    "rawText",
    "title",
    "accountNumber",
    "userId",
    "sessionId",
    "deviceId",
    "accountId",
    "categoryId",
    "memo",
  ])(
    "rejects unexpected %s rather than silently retaining or stripping it",
    (field) => {
      expect(
        NotificationIngestionInputSchema.safeParse({
          ...value,
          [field]: "private-value",
        }).success,
      ).toBe(false);
    },
  );
  it.each([
    { eventId: "not-a-uuid" },
    { eventId: "11111111-1111-1111-8111-111111111111" },
    { collectorVersion: 0 },
    { consentVersion: 0 },
    { collectorVersion: 2147483648 },
    { amountKrw: 0 },
    { amountKrw: -1 },
    { amountKrw: 1.1 },
    { amountKrw: 1_000_000_000_000 },
    { type: "card_approval" },
    { parserVersion: "unknown" },
    { sourceApp: "unknown.app" },
    { counterpartyName: " " },
    { counterpartyName: "x".repeat(81) },
    { counterpartyName: "private\ntext" },
    { receivedAt: "2026-11-02 10:00" },
    { receivedAt: "2026-02-30T00:00:00.000Z" },
  ])("rejects malformed or unsupported input %j", (change) => {
    expect(
      NotificationIngestionInputSchema.safeParse({ ...value, ...change })
        .success,
    ).toBe(false);
  });
  it("returns a small receipt without a second financial payload copy", () => {
    const receipt = { eventId, transactionId: eventId, timeNeedsReview: true };
    expect(NotificationReceiptSchema.parse(receipt)).toEqual(receipt);
    expect(
      NotificationReceiptSchema.safeParse({ ...receipt, amountKrw: 20_000 })
        .success,
    ).toBe(false);
  });

  describe("explicit synthetic fees", () => {
    const shell = { ...value, sourceApp: "com.android.shell", parserVersion: "financial-message-v1" };

    it.each(["income", "expense"])("preserves the primary and fee amounts for %s", (type) => {
      expect(SyntheticNotificationIngestionInputSchema.safeParse({
        ...shell, type, feeKrw: 370,
      })).toMatchObject({ success: true, data: { amountKrw: 20_000, feeKrw: 370 } });
    });

    it.each([0, -1, 1.25, "370", null, 1_000_000_000_000])("rejects invalid fee %j", (feeKrw) => {
      expect(NotificationIngestionInputSchema.safeParse({ ...shell, feeKrw }).success).toBe(false);
    });

    it.each([value, { ...value, parserVersion: shell.parserVersion }, { ...shell, parserVersion: "kb-v1" }])(
      "does not authorize fees outside the explicit shell format",
      (event) => {
        expect(NotificationIngestionInputSchema.safeParse({ ...event, feeKrw: 370 }).success).toBe(false);
      },
    );
  });
});
