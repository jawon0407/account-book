import { expect, it } from "vitest";
import { LedgerTimeZoneSchema } from "./ledger-time.js";
import { residenceCountries, zonesForCountry } from "./residence-catalog.js";

it("offers one zone for Korea and distinct region choices for the United States", () => {
  expect(residenceCountries).toContainEqual({ code: "KR", name: "대한민국" });
  expect(zonesForCountry("KR")).toEqual(["Asia/Seoul"]);
  expect(zonesForCountry("US")).toEqual(expect.arrayContaining(["America/New_York", "America/Los_Angeles"]));
  expect(zonesForCountry("ZZ")).toEqual([]);
  expect(zonesForCountry("__proto__")).toEqual([]);
});

it("offers only time zones the pinned server runtime accepts", () => {
  const unsupported = residenceCountries.flatMap(({ code }) =>
    zonesForCountry(code).filter(zone => !LedgerTimeZoneSchema.safeParse(zone).success)
      .map(zone => `${code}:${zone}`),
  );
  expect(unsupported).toEqual([]);
});
