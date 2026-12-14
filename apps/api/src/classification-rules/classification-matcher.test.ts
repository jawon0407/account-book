import { describe, expect, it } from "vitest";
import type { ClassificationRule } from "@account-book/contracts";
import {
  classify,
  ruleMatches,
  type ClassificationSample,
} from "./classification-matcher.js";
const rule: ClassificationRule = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "체육관",
  enabled: true,
  kind: "expense",
  categoryId: "22222222-2222-4222-8222-222222222222",
  accountId: null,
  sourceApp: null,
  counterparties: ["합성 결제", "명시 별칭"],
  minAmount: 2500,
  maxAmount: 3000,
  weekdays: [],
  startTime: null,
  endTime: null,
  version: 1,
  updatedAt: "2026-11-04T00:00:00Z",
};
const sample: ClassificationSample = {
  kind: "expense",
  amountKrw: 2500,
  counterpartyName: "합성 결제",
  accountId: null,
  sourceApp: "com.android.shell",
  time: {
    occurredOn: "2026-11-04",
    occurredAt: "2026-11-04T14:00:00Z",
    precision: "minute",
    source: "notification",
    sourceTimeZone: null,
    ledgerTimeZone: "Asia/Seoul",
  },
};
describe("optional exact classification", () => {
  it("requires explicit activation and exact alias", () => {
    expect(ruleMatches({ ...rule, enabled: false }, sample)).toBe(false);
    expect(
      ruleMatches(rule, { ...sample, counterpartyName: "합성 결제2" }),
    ).toBe(false);
    expect(
      ruleMatches(rule, { ...sample, counterpartyName: "명시 별칭" }),
    ).toBe(true);
  });
  it.each([2499, 3001])(
    "rejects amount outside inclusive range %s",
    (amountKrw) =>
      expect(ruleMatches(rule, { ...sample, amountKrw })).toBe(false),
  );
  it.each([2500, 3000])("accepts inclusive boundary %s", (amountKrw) =>
    expect(ruleMatches(rule, { ...sample, amountKrw })).toBe(true),
  );
  it("ANDs direction account and source", () => {
    expect(ruleMatches(rule, { ...sample, kind: "income" })).toBe(false);
    expect(ruleMatches({ ...rule, accountId: rule.id }, sample)).toBe(false);
    expect(
      ruleMatches({ ...rule, sourceApp: "viva.republica.toss" }, sample),
    ).toBe(false);
  });
  it("uses residence day and start day for overnight interval", () => {
    const r = { ...rule, weekdays: [3], startTime: "22:00", endTime: "02:00" };
    expect(ruleMatches(r, sample)).toBe(true);
    expect(
      ruleMatches(r, {
        ...sample,
        time: {
          ...sample.time!,
          occurredOn: "2026-11-05",
          occurredAt: "2026-11-04T16:59:00Z",
          precision: "minute",
          source: "notification",
          sourceTimeZone: null,
          ledgerTimeZone: "Asia/Seoul",
        },
      }),
    ).toBe(true);
    expect(
      ruleMatches(r, {
        ...sample,
        time: {
          ...sample.time!,
          occurredOn: "2026-11-05",
          occurredAt: "2026-11-04T17:00:00Z",
          precision: "minute",
          source: "notification",
          sourceTimeZone: null,
          ledgerTimeZone: "Asia/Seoul",
        },
      }),
    ).toBe(false);
  });
  it("does not use receipt estimates or date-only for time restrictions", () => {
    expect(
      ruleMatches(
        { ...rule, weekdays: [3] },
        {
          ...sample,
          time: {
            ...sample.time!,
            occurredAt: "2026-11-04T14:00:00Z",
            precision: "minute",
            source: "device_received",
            sourceTimeZone: null,
            ledgerTimeZone: "Asia/Seoul",
          },
        },
      ),
    ).toBe(false);
    expect(
      ruleMatches(
        { ...rule, startTime: "22:00", endTime: "23:00" },
        { ...sample, time: undefined },
      ),
    ).toBe(false);
  });
  it("keeps conflicts unclassified but permits same-category matches", () => {
    expect(
      classify([rule, { ...rule, id: rule.categoryId }], sample).categoryId,
    ).toBe(rule.categoryId);
    expect(
      classify(
        [rule, { ...rule, id: rule.categoryId, categoryId: rule.id }],
        sample,
      ).outcome,
    ).toBe("conflict");
  });
  it("honors exact start and exclusive end", () => {
    expect(
      ruleMatches({ ...rule, startTime: "23:00", endTime: "23:01" }, sample),
    ).toBe(true);
    expect(
      ruleMatches({ ...rule, startTime: "22:00", endTime: "23:00" }, sample),
    ).toBe(false);
  });
});
