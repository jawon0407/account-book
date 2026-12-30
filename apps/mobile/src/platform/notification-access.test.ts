import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.doUnmock("expo");
  vi.resetModules();
});

it.each([
  [false, false, false, "off"],
  [false, true, false, "foreground"],
  [true, true, false, "background"],
  [true, false, true, "background"],
  [true, false, false, "off"],
  [true, true, true, "off"],
  [false, false, true, "off"],
  [false, true, true, "off"],
  [true, false, undefined, "off"],
] as const)("selects an explicit capture runtime: background=%s synthetic=%s live=%s", async (
  backgroundCaptureEnabled, syntheticCaptureOnly, liveCaptureEnabled, expected,
) => {
  vi.doMock("expo", () => ({
    requireOptionalNativeModule: () => ({
      backgroundCaptureEnabled, syntheticCaptureOnly, liveCaptureEnabled,
    }),
  }));
  const { androidCapture, androidBackgroundCapture } = await import("./notification-access");
  expect(androidCapture !== null).toBe(expected === "foreground");
  expect(androidBackgroundCapture !== null).toBe(expected === "background");
});
