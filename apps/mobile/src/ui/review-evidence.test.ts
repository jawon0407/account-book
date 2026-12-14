import { describe, expect, it } from "vitest";
import { reviewEvidence } from "./review-evidence";
describe("review evidence", () => {
  it("shows ledger time and distinguishes estimated receipt time", () => {
    expect(
      reviewEvidence(
        {
          accountId: null,
          time: {
            occurredOn: "2026-11-04",
            occurredAt: "2026-11-04T06:10:00.000Z",
            precision: "minute",
            source: "device_received",
            sourceTimeZone: null,
            ledgerTimeZone: "Asia/Seoul",
          },
        },
        [],
      ),
    ).toContain("15:10 · Asia/Seoul\n수신 시각·추정 · 계좌 미지정");
  });
  it("does not invent a time or bank number for legacy records", () => {
    expect(
      reviewEvidence(
        {
          accountId: "00000000-0000-4000-8000-123456789abc",
          occurredOn: "2026-11-04",
        },
        [],
      ),
    ).toContain(
      "시각 미확인 · 시간대 미확인\n시각 미확인 · 계좌명 확인 필요 (장부 ID 56789abc)",
    );
  });
});
