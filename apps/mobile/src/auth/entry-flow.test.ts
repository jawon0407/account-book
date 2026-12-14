import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { EntryFlow, ENTRY_KEY } from "./entry-flow";
import { parseAuthReturn } from "./auth-return";
import { NativeClient } from "../api/native-client";
import { SessionManager } from "./session-manager";
import type { NativeEntryResult, NativeEntryStart } from "@account-book/contracts";

const deviceId = "22222222-2222-4222-8222-222222222222", flowId = "33333333-3333-4333-8333-333333333333";
const origin = "https://ledger.example", code = "A".repeat(43), token = "B".repeat(42) + "A";
const identity = { name: "private synthetic name", nickname: "private synthetic alias" };
const credential = { sessionToken: token, session: { authenticated: true as const, deviceId, userId: "11111111-1111-4111-8111-111111111111", refreshAt: "2030-01-01T00:00:00.000Z" } };
/** SessionManager and SecureStore interface are real; provider and HTTPS delivery are bounded doubles. */
async function fixture() {
  const values = new Map<string, string>(), requests: Request[] = [];
  const storage = { get: async (key: string) => values.get(key) ?? null, set: async (key: string, value: string) => { values.set(key, value); }, remove: async (key: string) => { values.delete(key); } };
  const manager = new SessionManager(new NativeClient(origin, async input => {
    requests.push(new Request(input)); return new Response(JSON.stringify({ signedOut: true }), { headers: { "content-type": "application/json" } });
  }), storage, () => deviceId);
  await manager.restore();
  let submitted: NativeEntryStart | null = null;
  let redeem: () => Promise<NativeEntryResult> = async () => ({ status: "sign_in_required" });
  const api = {
    availability: async () => ({ available: true, enabledProviders: ["google" as const] }),
    start: async (input: NativeEntryStart) => { submitted = input; return { flowId, expiresAt: "2030-01-01T00:00:00.000Z", browserUrl: input.purpose === "oauth" ? `${origin}/api/auth/native/browser?flowId=${flowId}&code=${code}` : null }; },
    redeem: vi.fn(async () => redeem()),
  };
  const dependencies = { api, origin, storage, manager, createVerifier: () => "a".repeat(64),
    challenge: async (value: string) => createHash("sha256").update(value).digest("base64url"), openBrowser: vi.fn(async () => undefined), now: () => Date.parse("2026-11-11T00:00:00Z") };
  const entry = new EntryFlow(dependencies); await entry.restore();
  return { entry, manager, values, storage, api, dependencies, requests,
    returnUrl: () => `account-book-dev://auth-return?flowId=${flowId}&state=${submitted!.state}&code=${code}`,
    setRedeem: (value: () => Promise<NativeEntryResult>) => { redeem = value; } };
}
describe("app entry lifecycle", () => {
  it("returns to a clean login form when signing out after successful OAuth", async () => {
    const f = await fixture();
    f.setRedeem(async () => ({ status: "authenticated", credential }));
    await f.entry.start({ purpose: "oauth", provider: "google", intent: "sign_in" });
    await f.entry.acceptReturn(f.returnUrl());
    expect(f.manager.snapshot().status).toBe("ready");
    await f.manager.signOut();
    expect(f.manager.snapshot().status).toBe("signed_out");
    expect(f.entry.snapshot()).toMatchObject({ screen: "login", notice: null, busy: false });
  });
  it("still offers signup after cancelling an entry attempt while provider availability is loading", async () => {
    const f = await fixture();
    let finish!: () => void, start!: () => void;
    const contacted = new Promise<void>(done => { start = done; });
    const reply = new Promise<void>(done => { finish = done; });
    const entry = new EntryFlow({...f.dependencies, api: {...f.api, availability: async () => {
      start(); await reply; return { available: true, enabledProviders: [] };
    }}});
    const restoring = entry.restore();
    await contacted;
    await entry.cancel(); // the password sign-in action cancels any outstanding entry
    finish(); await restoring;
    expect(entry.snapshot()).toMatchObject({screen:"login", loading:false, available:true});
    entry.show("sign_up");
    await entry.start({purpose:"sign_up",...identity,email:"qa@example.test",password:"test-password-123"});
    expect(entry.snapshot().screen).toBe("waiting");
  });
  it("ignores an older provider availability response after a newer check has disabled signup", async () => {
    const f = await fixture();
    let finish!: () => void, start!: () => void;
    const contacted = new Promise<void>(done => { start = done; });
    const reply = new Promise<void>(done => { finish = done; });
    const availability = vi.fn().mockImplementationOnce(async () => {start(); await reply; return {available:true,enabledProviders:["google"]};})
      .mockResolvedValue({available:false,enabledProviders:[]});
    const entry = new EntryFlow({...f.dependencies, api: {...f.api, availability}});
    const old = entry.restore(); await contacted; await entry.restore(); finish(); await old;
    expect(entry.snapshot()).toMatchObject({available:false,providers:[],loading:false});
  });
  it("stores only proof and flow binding, not email/password, and restores the same installation", async () => {
    const f = await fixture();
    await f.entry.start({ purpose: "sign_up", ...identity, email: "private@example.test", password: "private-password-123" });
    expect(f.values.get(ENTRY_KEY)).not.toContain("private");
    expect(f.values.get(ENTRY_KEY)).toContain("verifier");
    const restarted = new EntryFlow(f.dependencies); await restarted.restore();
    expect(restarted.snapshot().screen).toBe("waiting");
    await restarted.acceptReturn(f.returnUrl());
    expect(restarted.snapshot().screen).toBe("signup_complete"); expect(f.values.has(ENTRY_KEY)).toBe(false);
    expect(f.manager.snapshot().status).toBe("signed_out");
    await restarted.cancel(); expect(restarted.snapshot().screen).toBe("login");
  });
  it("rejects unsolicited/wrong-state links before any redemption", async () => {
    const f = await fixture(); await f.entry.start({ purpose: "recovery", email: "synthetic@example.test" });
    await f.entry.acceptReturn(f.returnUrl().replace(/state=[^&]+/u, `state=${"C".repeat(42)}A`));
    expect(f.entry.snapshot().error).toContain("인증 링크"); expect(f.api.redeem).not.toHaveBeenCalled();
  });
  it("requires valid new password and never turns recovery into native login", async () => {
    const f = await fixture(); f.setRedeem(async () => ({ status: "password_updated" }));
    await f.entry.start({ purpose: "recovery", email: "synthetic@example.test" }); await f.entry.acceptReturn(f.returnUrl());
    expect(f.entry.snapshot().screen).toBe("password"); expect(f.api.redeem).not.toHaveBeenCalled();
    await f.entry.finish("short"); expect(f.entry.snapshot().screen).toBe("password"); expect(f.values.has(ENTRY_KEY)).toBe(true);
    await f.entry.finish("new-password-123"); expect(f.manager.snapshot().status).toBe("signed_out"); expect(f.entry.snapshot().screen).toBe("password_complete");
  });
  it.each(["sign_up", "recovery"] as const)("does not announce %s completion for a mismatched redemption result", async purpose => {
    const f = await fixture();
    f.setRedeem(async () => purpose === "sign_up" ? { status: "password_updated" } : { status: "sign_in_required" });
    await f.entry.start(purpose === "sign_up" ? { purpose, ...identity, email: "synthetic@example.test", password: "long-password-123" } : { purpose, email: "synthetic@example.test" });
    await f.entry.acceptReturn(f.returnUrl());
    if (purpose === "recovery") await f.entry.finish("new-password-123");
    expect(f.entry.snapshot()).toMatchObject({ screen: "login", error: expect.any(String) });
    expect(f.manager.snapshot().status).toBe("signed_out");
  });
  it("accepts social credentials through secure persistence and ignores duplicate callback delivery", async () => {
    const f = await fixture(); f.setRedeem(async () => ({ status: "authenticated", credential }));
    await f.entry.start({ purpose: "oauth", provider: "google", intent: "sign_in" }); const url = f.returnUrl();
    await f.entry.acceptReturn(url); await f.entry.acceptReturn(url);
    expect(f.manager.snapshot()).toEqual({ status: "ready", userId: credential.session.userId }); expect(f.api.redeem).toHaveBeenCalledTimes(1);
    expect(f.entry.snapshot().error).toBeNull();
  });
  it.each(["recovery", "sign_up"] as const)("never grants a session to an email-only %s completion", async purpose => {
    const f = await fixture(); f.setRedeem(async () => ({ status: "authenticated", credential }));
    await f.entry.start(purpose === "recovery" ? { purpose, email: "synthetic@example.test" } : { purpose, ...identity, email: "synthetic@example.test", password: "long-password-123" });
    await f.entry.acceptReturn(f.returnUrl());
    if (purpose === "recovery") await f.entry.finish("new-password-123");
    expect(f.manager.snapshot().status).toBe("signed_out");
    expect(f.requests[0]?.url).toBe(origin + "/api/native/auth/sign-out");
    expect(f.entry.snapshot()).toMatchObject({ screen: "login", error: expect.any(String) });
  });
  it("cancels a slow redemption, revokes its late credential and never signs in", async () => {
    const f = await fixture(); let resolve!: (value: NativeEntryResult) => void;
    f.setRedeem(() => new Promise(r => { resolve = r; }));
    await f.entry.start({ purpose: "oauth", provider: "google", intent: "sign_in" });
    const callback = f.entry.acceptReturn(f.returnUrl());
    await vi.waitFor(() => expect(f.api.redeem).toHaveBeenCalledTimes(1));
    await f.entry.cancel(); resolve({ status: "authenticated", credential }); await callback;
    expect(f.manager.snapshot().status).toBe("signed_out"); expect(f.values.has(ENTRY_KEY)).toBe(false);
    expect(f.requests[0]?.url).toBe(`${origin}/api/native/auth/sign-out`);
  });
  it.each(["recovery", "sign_up", "oauth"] as const)("does not redeem %s when cancelled while secure proof removal is pending", async purpose => {
    const f = await fixture();
    f.setRedeem(async () => purpose === "recovery" ? { status: "password_updated" } : { status: "authenticated", credential });
    await f.entry.start(purpose === "oauth"
      ? { purpose, provider: "google", intent: "sign_in" }
      : purpose === "sign_up"
        ? { purpose, ...identity, email: "synthetic@example.test", password: "long-password-123" }
        : { purpose, email: "synthetic@example.test" });
    if (purpose === "recovery") await f.entry.acceptReturn(f.returnUrl());
    let resumeErase!: () => void, beganErase!: () => void;
    const paused = new Promise<void>(resolve => { resumeErase = resolve; });
    const erasing = new Promise<void>(resolve => { beganErase = resolve; });
    const remove = f.storage.remove;
    vi.spyOn(f.storage, "remove").mockImplementationOnce(async key => {
      beganErase(); await paused; await remove(key);
    });
    const finishing = purpose === "recovery" ? f.entry.finish("new-password-123") : f.entry.acceptReturn(f.returnUrl());
    await erasing;
    const cancelling = f.entry.cancel();
    resumeErase();
    await Promise.all([finishing, cancelling]);
    expect(f.api.redeem).not.toHaveBeenCalled();
    expect(f.manager.snapshot().status).toBe("signed_out");
    expect(f.values.has(ENTRY_KEY)).toBe(false);
    expect(f.entry.snapshot()).toMatchObject({ screen: "login", busy: false, error: null, notice: null });
  });
  it("erases proof before uncertain one-shot redemption and does not replay on restart", async () => {
    const f = await fixture(); f.setRedeem(async () => { throw new Error("network lost"); });
    await f.entry.start({ purpose: "sign_up", ...identity, email: "synthetic@example.test", password: "long-password-123" }); await f.entry.acceptReturn(f.returnUrl());
    expect(f.values.has(ENTRY_KEY)).toBe(false); expect(f.entry.snapshot().screen).toBe("login");
    const restarted = new EntryFlow(f.dependencies); await restarted.restore(); await restarted.acceptReturn(f.returnUrl());
    expect(f.api.redeem).toHaveBeenCalledTimes(1);
  });
  it("refuses to save a late start response after cancellation", async () => {
    const f = await fixture(); let resolve!: (value: Awaited<ReturnType<typeof f.api.start>>) => void;
    f.api.start = async () => new Promise(r => { resolve = r; });
    const pending = f.entry.start({ purpose: "recovery", email: "synthetic@example.test" });
    await vi.waitFor(() => expect(resolve).toBeDefined()); await f.entry.cancel();
    resolve({ flowId, expiresAt: "2030-01-01T00:00:00Z", browserUrl: null }); await pending;
    expect(f.values.has(ENTRY_KEY)).toBe(false); expect(f.entry.snapshot().screen).toBe("login");
  });
});
describe("app callback parsing", () => {
  it.each([
    "https://attacker.example/auth-return", "account-book-dev://auth-return/extra", "account-book-dev://user@auth-return",
    `account-book-dev://auth-return?flowId=${flowId}&state=${code}&code=${code}&code=${code}`,
    `account-book-dev://auth-return?flowId=${flowId}&state=${code}&code=${code}&token=secret`,
    `account-book-dev://auth-return?flowId=${flowId}&state=${code}&code=${code}#fragment`,
    `account-book-dev://auth-return?flowId=${flowId}&state=${code}&code=${code}&error=cancelled`,
  ])("rejects ambiguous or foreign callback %s", value => { expect(() => parseAuthReturn(value)).toThrow("AUTH_OAUTH_TRANSACTION_INVALID"); });
});
