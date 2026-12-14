import { expect, it, vi } from "vitest";
import { readBillDetail, saveBillTime, parseBillTime } from "./bill-actions";
const s = {
  userId: "10000000-0000-4000-8000-000000000001",
  deviceId: "20000000-0000-4000-8000-000000000002",
  collectorVersion: 1,
  consentVersion: 2,
};
const key = "30000000-0000-4000-8000-000000000003";
const item = { issuer: "NH농협카드", day: "2026-11-24", amount: "2500" };
function fixture() {
  const port = {
    preferences: vi.fn(async () => ({
      ...s,
      hour: 9,
      minute: 0,
      zone: "Asia/Seoul",
      schedulePending: false,
    })),
    details: vi.fn(async () => [item]),
    writeTicket: vi.fn(async () => 17),
    configure: vi.fn(async () => true),
    clear: vi.fn(async () => {}),
  };
  return {
    port,
    current: vi.fn(() => true),
    verify: vi.fn(
      async (): Promise<"allowed" | "revoked" | "unavailable"> => "allowed",
    ),
  };
}
it("passes only the opaque key and current verified owner to local details; no ledger write", async () => {
  const f = fixture();
  expect(await readBillDetail(f, s, key)).toEqual([item]);
  expect(f.verify).toHaveBeenCalledWith(s);
});
it.each(["revoked", "unavailable"] as const)(
  "does not fetch any amounts on %s",
  async (verdict) => {
    const f = fixture();
    f.verify.mockResolvedValue(verdict);
    expect(await readBillDetail(f, s, key)).toBeNull();
    expect(f.port.details).not.toHaveBeenCalled();
    expect(f.port.clear).toHaveBeenCalledTimes(verdict === "revoked" ? 1 : 0);
  },
);
it("discards a late local read and ignores a malformed tap", async () => {
  const f = fixture();
  expect(await readBillDetail(f, s, "not-a-ticket")).toBeNull();
  f.port.details.mockImplementationOnce(async () => {
    f.current.mockReturnValue(false);
    return [item];
  });
  expect(await readBillDetail(f, s, key)).toBeNull();
});
it("changes time only after current authority, in the ledger residence zone", async () => {
  const f = fixture();
  f.port.preferences.mockResolvedValue({
    ...s,
    zone: "Asia/Seoul",
    hour: 19,
    minute: 35,
    schedulePending: false,
  });
  expect(await saveBillTime(f, s, "Asia/Seoul", "19:35")).toBe(true);
  expect(f.port.configure).toHaveBeenCalledWith(s, "Asia/Seoul", 19, 35, 17);
  f.verify.mockImplementationOnce(async () => {
    f.current.mockReturnValue(false);
    return "allowed";
  });
  expect(await saveBillTime(f, s, "Asia/Seoul", "20:00")).toBe(false);
  expect(f.port.configure).toHaveBeenCalledTimes(1);
});
it("never guesses the residence or accepts invalid clock inputs", async () => {
  const f = fixture();
  for (const bad of ["24:00", "09:60", "9:1", "", "12:00Z"])
    expect(parseBillTime(bad)).toBeNull();
  expect(await saveBillTime(f, s, null, "09:00")).toBe(false);
  expect(f.verify).not.toHaveBeenCalled();
});

it.each(["refused", "exception"])(
  "reports saved-but-pending after OS %s, then confirmed after repair",
  async (failure) => {
    const f = fixture();
    f.port.preferences.mockResolvedValue({
      ...s,
      zone: "Asia/Seoul",
      hour: 10,
      minute: 15,
      schedulePending: true,
    });
    if (failure === "exception")
      f.port.configure.mockRejectedValueOnce(
        new Error("scheduler unavailable"),
      );
    else f.port.configure.mockResolvedValueOnce(false);
    expect(await saveBillTime(f, s, "Asia/Seoul", "10:15")).toBe("pending");
    f.port.preferences.mockResolvedValue({
      ...s,
      zone: "Asia/Seoul",
      hour: 10,
      minute: 15,
      schedulePending: false,
    });
    expect(await saveBillTime(f, s, "Asia/Seoul", "10:15")).toBe(true);
  },
);
it("does not report successful reservation for a deferred job skipped until the next foreground entry", async () => {
  const f = fixture();
  f.port.preferences.mockResolvedValue({
    ...s,
    zone: "Asia/Seoul",
    hour: 10,
    minute: 15,
    schedulePending: true,
  });
  expect(await saveBillTime(f, s, "Asia/Seoul", "10:15")).toBe("pending");
});
it("does not acknowledge an unsaved new time from an older pending setting", async () => {
  const f = fixture();
  f.port.configure.mockResolvedValue(false);
  f.port.preferences.mockResolvedValue({
    ...s,
    zone: "Asia/Seoul",
    hour: 9,
    minute: 0,
    schedulePending: true,
  });
  expect(await saveBillTime(f, s, "Asia/Seoul", "10:15")).toBe(false);
});
it("does not expose pending status from replaced consent or a session that left during readback", async () => {
  const f = fixture();
  f.port.configure.mockResolvedValue(false);
  const pending = {
    ...s,
    zone: "Asia/Seoul",
    hour: 10,
    minute: 15,
    schedulePending: true,
  };
  f.port.preferences.mockResolvedValueOnce({ ...pending, consentVersion: 3 });
  expect(await saveBillTime(f, s, pending.zone, "10:15")).toBe(false);
  f.port.preferences.mockImplementationOnce(async () => {
    f.current.mockReturnValue(false);
    return pending;
  });
  expect(await saveBillTime(f, s, pending.zone, "10:15")).toBe(false);
});
