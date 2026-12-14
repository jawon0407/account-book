import { expect, it } from "vitest";
import type { OpeningBaseline } from "@account-book/contracts";
import { openingBalanceInput } from "./opening-balance-model.js";
const snapshot: OpeningBaseline = { accountId: "11111111-1111-4111-8111-111111111111", version: 3, amountKrw: 100, referenceAt: "2026-11-10T04:15:12.345Z", referenceOn: "2026-11-10", timeZone: "Asia/Seoul", calculatedAt: "2026-11-11T00:00:00.000Z", recordedNetChangeKrw: 20, recordedBalanceKrw: 120, uncertainTransactionCount: 0, estimatedTransactionCount: 0, legacyOpeningBalance: false };
const draft = { enabled: true, amount: "0", changeReference: false, date: "", clock: "", timeZone: "" };
it("preserves exact reference seconds when changing an amount and distinguishes zero from unset", () => {
  expect(openingBalanceInput(snapshot, draft, Date.parse(snapshot.calculatedAt))).toEqual({ expectedVersion: 3, amountKrw: 0, referenceAt: "2026-11-10T04:15:12.345Z", timeZone: "Asia/Seoul" });
  expect(openingBalanceInput(snapshot, { ...draft, enabled: false }, Date.parse(snapshot.calculatedAt))).toEqual({ expectedVersion: 3, amountKrw: null, referenceAt: null, timeZone: null });
});
it("converts an explicit local reference without using the browser timezone", () => {
  expect(openingBalanceInput(snapshot, { ...draft, amount: "-1200", changeReference: true, date: "2026-11-10", clock: "13:15", timeZone: "Asia/Seoul" }, Date.parse(snapshot.calculatedAt))).toEqual({ expectedVersion: 3, amountKrw: -1200, referenceAt: "2026-11-10T04:15:00.000Z", timeZone: "Asia/Seoul" });
});
it.each(["", "1.5", "1e3", "9007199254740992"])("rejects invalid integer amount %s", amount => {
  expect(() => openingBalanceInput(snapshot, { ...draft, amount })).toThrow();
});
it("rejects future reference, legacy double-counting, DST gaps and ambiguous clocks", () => {
  expect(() => openingBalanceInput(snapshot, { ...draft, changeReference: true, date: "2026-11-12", clock: "00:00", timeZone: "UTC" }, Date.parse(snapshot.calculatedAt))).toThrow();
  expect(() => openingBalanceInput({ ...snapshot, legacyOpeningBalance: true }, draft)).toThrow();
  for (const [date, clock] of [["2026-03-08", "02:30"], ["2026-11-01", "01:30"]]) {
    expect(() => openingBalanceInput(snapshot, { ...draft, changeReference: true, date: date!, clock: clock!, timeZone: "America/New_York" })).toThrow();
  }
});
