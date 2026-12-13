import { expect, it } from "vitest";
import { residenceCountries, zonesForCountry } from "./residence-catalog.js";

it("offers one zone for Korea and distinct region choices for the United States", () => {
  expect(residenceCountries).toContainEqual({ code: "KR", name: "대한민국" });
  expect(zonesForCountry("KR")).toEqual(["Asia/Seoul"]);
  expect(zonesForCountry("US")).toEqual(expect.arrayContaining(["America/New_York", "America/Los_Angeles"]));
  expect(zonesForCountry("ZZ")).toEqual([]);
  expect(zonesForCountry("__proto__")).toEqual([]);
});
