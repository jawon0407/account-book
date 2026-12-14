import { describe, expect, it } from "vitest";
import { NativeClient } from "../api/native-client";
import { SessionManager, SESSION_KEY, DEVICE_KEY } from "../auth/session-manager";

const userId = "11111111-1111-4111-8111-111111111111", deviceId = "22222222-2222-4222-8222-222222222222";
const scope = {userId, deviceId, collectorVersion: 1, consentVersion: 2};

function setup(mode: "valid" | "revoked" | "offline" | "refresh" | "changed" = "valid") {
  const origin = "https://ledger.example";
  const identity = {authenticated: true, userId, deviceId,
    refreshAt: mode === "refresh" ? "2025-01-01T00:00:00.000Z" : "2099-01-01T00:00:00.000Z"};
  const stored = JSON.stringify({origin, session: identity, sessionToken: "A".repeat(43)});
  const values = new Map([[SESSION_KEY, stored], [DEVICE_KEY, deviceId]]);
  const calls: string[] = [];
  let switched = false;
  let onConsent: (() => void) | undefined;
  const client = new NativeClient(origin, async (input) => {
    const req = new Request(input), path = new URL(req.url).pathname;
    calls.push(req.method + " " + path);
    if (mode === "offline") throw new Error("offline");
    let value: unknown = identity;
    if (path.endsWith("/auth/reminder-authority") && req.method === "POST") {
      const expected = await req.json();
      onConsent?.();
      value = {allowed: mode !== "changed" && mode !== "revoked" && !switched &&
        req.headers.get("authorization") === "Bearer " + "A".repeat(43) &&
        expected.userId === userId && expected.deviceId === deviceId &&
        expected.collectorVersion === 1 && expected.consentVersion === 2};
    }
    return new Response(JSON.stringify(value), {headers: {"content-type":"application/json"}});
  });
  const manager = new SessionManager(client, {
    get: async k => values.get(k) ?? null, set: async(k,v) => {values.set(k,v);}, remove: async k => {values.delete(k);},
  }, () => {throw new Error("must not mint an installation");});
  return {manager, calls, values, stored, replaceDevice() {switched = true;}, duringConsent(fn: () => void) {onConsent = fn;}};
}

describe("noninteractive reminder authorization", () => {
  it.each([["valid","allowed"],["offline","unavailable"],["refresh","allowed"],
    ["changed","revoked"],["revoked","revoked"]] as const)("cold %s without auth writes", async (mode, outcome) => {
    const f = setup(mode);
    expect(await f.manager.verifyReminderAuthority(scope)).toBe(outcome);
    expect(f.calls).toEqual(["POST /api/native/auth/reminder-authority"]);
    expect(f.values.get(SESSION_KEY)).toBe(f.stored);
    expect(f.manager.snapshot().status).toBe("starting");
  });
  it("checks owner and version before exposing a cached bill", async () => {
    const f = setup();
    expect(await f.manager.verifyReminderAuthority({...scope, userId:deviceId})).toBe("revoked");
    expect(f.calls).toEqual([]);
    expect(await f.manager.verifyReminderAuthority({...scope, consentVersion:8})).toBe("revoked");
    f.values.clear();
    expect(await f.manager.verifyReminderAuthority(scope)).toBe("revoked");
    expect(f.values.size).toBe(0);
  });
  it("ignores late consent if sign-out started during the read", async () => {
    const f = setup();
    let logout: Promise<void> | undefined;
    f.duringConsent(() => { logout = f.manager.signOut(); });
    expect(await f.manager.verifyReminderAuthority(scope)).toBe("unavailable");
    await logout;
    expect(f.values.has(SESSION_KEY)).toBe(false);
  });
  it("refuses old device approval when the representative changes before the verdict", async () => {
    const f = setup();
    f.duringConsent(f.replaceDevice);
    expect(await f.manager.verifyReminderAuthority(scope)).toBe("revoked");
  });
  it("discards a stale verdict if another runtime replaces the saved credential while waiting", async () => {
    const f = setup();
    f.duringConsent(() => {
      f.values.set(SESSION_KEY, JSON.stringify({...JSON.parse(f.stored),sessionToken:"B".repeat(42)+"A"}));
    });
    expect(await f.manager.verifyReminderAuthority(scope)).toBe("unavailable");
    expect(f.values.has(SESSION_KEY)).toBe(true);
  });
  it.each(["withdraw", "deactivate"] as const)("%s immediately fences a pending reminder read", async (action) => {
    const f = setup(); let withdrawal: Promise<unknown> | undefined;
    await f.manager.restore();
    f.duringConsent(() => { withdrawal = (action === "withdraw"
      ? f.manager.changeNotificationConsent({action,expectedVersion:2})
      : f.manager.changeCollector({action,expectedVersion:1})).catch(() => undefined); });
    expect(await f.manager.verifyReminderAuthority(scope)).toBe("unavailable");
    await withdrawal;
  });
});
