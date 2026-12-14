import { describe, expect, it } from "vitest";
import {
  normalizeBirthday,
  shouldOfferOptionalProfile,
} from "./optional-profile";

describe("optional signup profile", () => {
  it("only prompts an eligible authenticated owner without a local decision", () => {
    expect(shouldOfferOptionalProfile(undefined, false)).toBe(false);
    expect(shouldOfferOptionalProfile(true, true)).toBe(false);
    expect(shouldOfferOptionalProfile(true, false)).toBe(true);
  });
  it("allows omission and valid leap days, never a normalized overflow or future date", () => {
    expect(normalizeBirthday("", "2026-12-02")).toBe(null);
    expect(normalizeBirthday("2000. 02. 29.", "2026-12-02")).toBe("2000-02-29");
    for (const input of [
      "2025-02-29",
      "2026-12-03",
      "2000-13-01",
      "1999abc0101",
    ])
      expect(() => normalizeBirthday(input, "2026-12-02")).toThrow();
  });
});
