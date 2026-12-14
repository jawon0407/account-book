import { describe, expect, it } from "vitest";
import { createAndroidCapture, CaptureSnapshotSchema } from "./android-capture";
describe("capture native boundary", () => {
  it("accepts a confirmed movement with neither account nor counterparty", () => {
    expect(CaptureSnapshotSchema.parse({running:true, parsed:1, unrecognized:0, last:{
      direction:"income", amount:5000, counterparty:null, accountHint:null, localTime:"",
      receivedAt:1793685600000, timeNeedsReview:true,
    }}).last?.amount).toBe(5000);
  });
  it.each(["2026/11/03 15:53", "", "02/30 25:00"])("keeps an uncertain or full-year clock available for review: %s", async localTime => {
    const port = createAndroidCapture({ beginCapture: async () => 1, beginCaptureVerification: async () => 1, renewCapture: async () => true,
      stopCapture: async () => undefined,
      captureSnapshot: async () => ({ running: true, parsed: 1, unrecognized: 0, last: {
        direction: "expense", amount: 20000, counterparty: "합성 상점", accountHint: "***123",
        localTime, receivedAt: 1793685600000, timeNeedsReview: true,
      } }),
    });
    expect((await port.snapshot()).last?.localTime).toBe(localTime);
  });
  it("does not enable delivery on an older APK or acknowledge non-boolean success", async () => {
    const module = { beginCapture: async () => 1, beginCaptureVerification: async () => 1,
      renewCapture: async () => true, stopCapture: async () => undefined,
      captureSnapshot: async () => ({ running: false, parsed: 0, unrecognized: 0, last: null }) };
    await expect(createAndroidCapture(module).pending(1)).rejects.toThrow("CAPTURE_UNAVAILABLE");
    await expect(createAndroidCapture(module).acknowledge(1, "id")).rejects.toThrow("CAPTURE_UNAVAILABLE");
    const port = createAndroidCapture({ ...module, pendingCaptureEvents: async () => [],
      acknowledgeCaptureEvent: async () => "true" });
    await expect(port.pending(1)).resolves.toEqual([]);
    await expect(port.acknowledge(1, "id")).resolves.toBe(false);
  });
  it("refuses an older APK without capture methods", async () => {
    const port = createAndroidCapture(null);
    await expect(port.begin()).rejects.toThrow("CAPTURE_UNAVAILABLE");
    await expect(port.stop()).resolves.toBeUndefined();
  });
  it("rejects malformed snapshots and unexpected raw content", async () => {
    const port = createAndroidCapture({ beginCapture: async () => 1, beginCaptureVerification: async () => 1, renewCapture: async () => true,
      stopCapture: async () => undefined,
      captureSnapshot: async () => ({ running: true, parsed: 1, unrecognized: 0, last: null, rawText: "private" }),
    });
    await expect(port.snapshot()).rejects.toThrow();
  });
});
