import { describe, expect, it } from "vitest";
import { LedgerSummarySchema, LedgerSummaryTotalsSchema } from "./ledger-summary.js";

const totals = {
  count: 3, incomeKrw: 250, expenseKrw: 200, netChangeKrw: 50,
  transferInKrw: 0, transferOutKrw: 0, linkedReturnKrw: 200,
  compensationKrw: 50, incomeExcludingTransfersAndReturnsKrw: 50,
  expenseExcludingTransfersKrw: 200, netConsumptionKrw: 0, uncertainTimeCount: 0,
};

describe("net consumption summary contract", () => {
  it.each([0, 500, -200, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER])("preserves signed safe consumption %s in totals and buckets", netConsumptionKrw => {
    const value = { groupBy: "month", totals: { ...totals, netConsumptionKrw }, buckets: [{ key: "2026-11", totals: { ...totals, netConsumptionKrw } }] };
    expect(LedgerSummarySchema.parse(value)).toEqual(value);
  });
  it("requires the separate metric rather than treating absence as zero", () => {
    const { netConsumptionKrw: _unused, ...missing } = totals;
    void _unused;
    expect(LedgerSummaryTotalsSchema.safeParse(missing).success).toBe(false);
  });
  it.each([null, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.MIN_SAFE_INTEGER - 1])("rejects invalid consumption %s", netConsumptionKrw => {
    expect(LedgerSummaryTotalsSchema.safeParse({ ...totals, netConsumptionKrw }).success).toBe(false);
  });
});
