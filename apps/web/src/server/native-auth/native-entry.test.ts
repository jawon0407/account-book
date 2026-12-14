import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { entryFixture } from "./native-entry.test-fixture.js";
import { NativeEntryController } from "./native-entry-controller.js";

/** Uses the actual provider callback URL produced by OAuthService, not a reconstructed expected state. */
async function social(f = entryFixture(), intent: "sign_in" | "sign_up" = "sign_in") {
  const started = await f.service.start({ ...f.proof, purpose: "oauth", provider: "google", intent });
  const launch = new URL(started.browserUrl!);
  await f.service.browser(started.flowId, launch.searchParams.get("code")!, f.browser);
  const callback = f.callback(); callback.searchParams.set("code", "provider-code");
  const returned = new URL(await f.service.callback(callback.searchParams, f.browser));
  return { f, started, returned, redeem: { flowId: started.flowId, code: returned.searchParams.get("code")!, verifier: f.verifier, deviceId: f.deviceId } };
}
describe("native entry provider-to-app boundary", () => {
  it("keeps provider tokens server-side and creates an install-bound Android session only on redemption", async () => {
    const { f, started, returned, redeem } = await social();
    expect(f.sessions).toHaveLength(0);
    expect(`${JSON.stringify(started)} ${returned.href}`).not.toContain("provider-access");
    expect(returned.protocol).toBe("account-book-dev:");
    expect(returned.searchParams.get("state")).toBe(f.state);
    const result = await f.service.redeem(redeem);
    expect(result.status).toBe("authenticated");
    expect(f.sessions).toHaveLength(1);
    expect(f.sessions[0]).toMatchObject({ clientChannel: "android", deviceId: f.deviceId, userId: f.pair.userId });
    expect(JSON.stringify(result)).not.toContain("provider-access");
    await expect(f.service.redeem(redeem)).rejects.toMatchObject({ code: "AUTH_OAUTH_TRANSACTION_INVALID" });
  });
  it("rejects a wrong verifier, installation, password purpose and replay without consuming the correct proof", async () => {
    const { f, redeem } = await social();
    for (const extra of [{ verifier: "b".repeat(64) }, { deviceId: "44444444-4444-4444-8444-444444444444" }, { password: "valid-new-password" }]) {
      await expect(f.service.redeem({ ...redeem, ...extra })).rejects.toMatchObject({ code: "AUTH_OAUTH_TRANSACTION_INVALID" });
    }
    const results = await Promise.allSettled([f.service.redeem(redeem), f.service.redeem(redeem)]);
    expect(results.filter(value => value.status === "fulfilled")).toHaveLength(1);
    expect(f.sessions).toHaveLength(1);
  });
  it("requires the one-shot browser launch and matching browser cookie before OAuth exchange", async () => {
    const f = entryFixture();
    const started = await f.service.start({ ...f.proof, purpose: "oauth", provider: "google", intent: "sign_in" });
    const callback = f.callback(); callback.searchParams.set("code", "provider-code");
    await expect(f.service.callback(callback.searchParams, null)).rejects.toThrow();
    const code = new URL(started.browserUrl!).searchParams.get("code")!;
    await f.service.browser(started.flowId, code, f.browser);
    await expect(f.service.browser(started.flowId, code, f.browser)).rejects.toThrow();
    await expect(f.service.callback(callback.searchParams, "C".repeat(42) + "A")).rejects.toThrow();
    expect(f.provider.calls.exchangeOAuthCode).toHaveLength(0);
    await f.service.callback(callback.searchParams, f.browser);
    await expect(f.service.callback(callback.searchParams, f.browser)).rejects.toThrow();
    expect(f.provider.calls.exchangeOAuthCode).toHaveLength(1);
  });
  it("preserves separate social signup intent without minting any app session", async () => {
    const { f, redeem } = await social(entryFixture(), "sign_up");
    expect(await f.service.redeem(redeem)).toEqual({ status: "sign_in_required" });
    expect(f.sessions).toHaveLength(0);
  });
  it("expires redemption at the two-minute boundary", async () => {
    const { f, redeem } = await social(); f.advance(120000);
    await expect(f.service.redeem(redeem)).rejects.toThrow(); expect(f.sessions).toHaveLength(0);
  });
  it("expires provider callbacks before exchanging code and rejects tampered encrypted handoff data", async () => {
    const f = entryFixture(), start = await f.service.start({ ...f.proof, purpose: "oauth", provider: "google", intent: "sign_in" });
    await f.service.browser(start.flowId, new URL(start.browserUrl!).searchParams.get("code")!, f.browser);
    f.advance(600000); const callback = f.callback(); callback.searchParams.set("code", "provider-code");
    await expect(f.service.callback(callback.searchParams, f.browser)).rejects.toThrow(); expect(f.provider.calls.exchangeOAuthCode).toHaveLength(0);
    const second = await social(); const row = second.f.flows.rows.get(second.started.flowId)!;
    second.f.flows.rows.set(row.id, { ...row, payload: { ...row.payload, ciphertext: "AAAA" } });
    await expect(second.f.service.redeem(second.redeem)).rejects.toThrow(); expect(second.f.sessions).toHaveLength(0);
  });
  it("confirms email and revokes temporary provider credentials without creating a login session", async () => {
    const f = entryFixture();
    const started = await f.service.start({ ...f.proof, purpose: "sign_up", email: "synthetic@example.test", password: "long-password-123", name: "가상이름", nickname: "가상별명" });
    const callback = new URL(f.provider.calls.signUp[0]![1]); callback.searchParams.set("code", "email-code");
    const returned = new URL(await f.service.callback(callback.searchParams, null));
    expect(await f.service.redeem({ flowId: started.flowId, code: returned.searchParams.get("code"), deviceId: f.deviceId, verifier: f.verifier })).toEqual({ status: "sign_in_required" });
    expect(f.provider.calls.signOut).toEqual([[f.pair.accessToken, f.pair.refreshToken]]); expect(f.sessions).toHaveLength(0);
  });
  it("requires the recovery purpose and updates password once while revoking existing sessions", async () => {
    const f = entryFixture();
    const started = await f.service.start({ ...f.proof, purpose: "recovery", email: "synthetic@example.test" });
    const callback = new URL(f.provider.calls.requestPasswordReset[0]![1]); callback.searchParams.set("code", "recovery-code");
    const returned = new URL(await f.service.callback(callback.searchParams, null));
    const redeem = { flowId: started.flowId, code: returned.searchParams.get("code"), deviceId: f.deviceId, verifier: f.verifier };
    await expect(f.service.redeem(redeem)).rejects.toThrow();
    expect(await f.service.redeem({ ...redeem, password: "new-password-123" })).toEqual({ status: "password_updated" });
    expect(f.revoked()).toBe(f.pair.userId); expect(f.sessions).toHaveLength(0);
    await expect(f.service.redeem({ ...redeem, password: "other-password-123" })).rejects.toThrow();
    expect(f.provider.calls.updatePassword).toHaveLength(1);
  });
  it("requires email proof before binding a registration name and ignores absent, omitted and mismatched recovery matches", async () => {
    const f = entryFixture(), email = f.pair.user.email;
    const started = await f.service.start({ ...f.proof, purpose: "sign_up", email, password: "long-password-123", name: "가상이름", nickname: "별명" });
    expect(f.registered.size).toBe(0);
    expect(JSON.stringify([...f.flows.rows.values()])).not.toContain("가상이름");
    const callback = new URL(f.provider.calls.signUp[0]![1]); callback.searchParams.set("code", "email-code");
    await f.service.callback(callback.searchParams, null);
    expect(f.registered.get(f.pair.userId)).toEqual({ name: "가상이름", nickname: "별명" });
    const request = (address: string, name?: string) => f.service.start({ ...f.proof, purpose: "recovery", email: address, name });
    for (const [address, name] of [[email, "다른이름"], [email, undefined], ["nobody@example.test", "가상이름"]] as const) {
      expect(await request(address, name)).toMatchObject({ browserUrl: null });
    }
    expect(f.provider.calls.requestPasswordReset).toHaveLength(0);
    expect(await request(email, "가상이름")).toMatchObject({ browserUrl: null });
    expect(f.provider.calls.requestPasswordReset).toHaveLength(1);
    expect(started.browserUrl).toBe(null);
  });
  it("rejects disabled providers and unknown redirect parameters before any provider request", async () => {
    const f = entryFixture();
    await expect(f.service.start({ ...f.proof, purpose: "oauth", provider: "kakao", intent: "sign_in" })).rejects.toThrow();
    await expect(f.service.start({ ...f.proof, purpose: "oauth", provider: "google", intent: "sign_in", returnUrl: "https://attacker.example" })).rejects.toThrow();
    expect(f.provider.calls.startOAuth).toHaveLength(0);
  });
  it("does not turn provider cancellation into a redeemable code", async () => {
    const f = entryFixture(); const start = await f.service.start({ ...f.proof, purpose: "oauth", provider: "google", intent: "sign_in" });
    await f.service.browser(start.flowId, new URL(start.browserUrl!).searchParams.get("code")!, f.browser);
    const callback = f.callback(); callback.searchParams.set("error", "access_denied");
    const returned = new URL(await f.service.callback(callback.searchParams, f.browser));
    expect(returned.searchParams.get("error")).toBe("cancelled"); expect(returned.searchParams.has("code")).toBe(false);
    expect(f.provider.calls.exchangeOAuthCode).toHaveLength(0);
  });
});

describe("native entry HTTP separation", () => {
  it("returns the same unauthenticated receipt for an absent, mismatched or deliverable email/name", async () => {
    const f = entryFixture(), controller = new NativeEntryController(new URL("https://ledger.example"), f.service, { consume: async () => true });
    f.registered.set(f.pair.userId,{name:"가상이름",nickname:"별명"});
    for (const [email,name] of [["absent@example.test","가상이름"],[f.pair.user.email,"다른이름"],[f.pair.user.email,"가상이름"]]) {
      const response = await controller.handle("start",new Request("https://ledger.example/api/native/auth/entry/start",{
        method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...f.proof,purpose:"recovery",email,name}),
      }));
      expect(response.status).toBe(200);
      expect(Object.keys(await response.json()).sort()).toEqual(["browserUrl","expiresAt","flowId"]);
      expect(response.headers.get("Set-Cookie")).toBeNull();
    }
    expect(f.provider.calls.requestPasswordReset).toHaveLength(1);
  });
  it("sets a dedicated browser cookie, then redirects with only one-time app code and state", async () => {
    const f = entryFixture(), controller = new NativeEntryController(new URL("https://ledger.example"), f.service, { consume: async () => true });
    const started = await f.service.start({ ...f.proof, purpose: "oauth", provider: "google", intent: "sign_in" });
    const browser = await controller.handle("browser", new Request(started.browserUrl!));
    expect(browser.status).toBe(303); expect(browser.headers.get("location")).toBe("https://provider.example/authorize");
    const cookie = browser.headers.get("set-cookie")!;
    expect(cookie).toContain("Secure; HttpOnly; SameSite=Lax");
    const callback = f.callback(); callback.searchParams.set("code", "provider-code");
    const response = await controller.handle("callback", new Request(callback, { headers: { cookie: cookie.split(";")[0]! } }));
    expect(response.status).toBe(303); expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    const location = new URL(response.headers.get("location")!);
    expect([...location.searchParams.keys()].sort()).toEqual(["code", "flowId", "state"]); expect(f.sessions).toHaveLength(0);
  });
  it.each([{ cookie: "session=web" }, { origin: "https://ledger.example" }, { authorization: "Bearer app-token" }, { "sec-fetch-site": "same-origin" }])("rejects mixed authority %j", async headers => {
    const f = entryFixture(), controller = new NativeEntryController(new URL("https://ledger.example"), f.service, { consume: async () => true });
    const response = await controller.handle("start", new Request("https://ledger.example/api/native/auth/entry/start", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" }));
    expect(response.status).toBe(403); expect(f.flows.rows.size).toBe(0);
  });
  it("enforces rate limits before sending email and keeps errors uncacheable", async () => {
    const f = entryFixture(), controller = new NativeEntryController(new URL("https://ledger.example"), f.service, { consume: async () => false });
    const response = await controller.handle("start", new Request("https://ledger.example/api/native/auth/entry/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...f.proof, purpose: "recovery", email: "synthetic@example.test" }) }));
    expect(response.status).toBe(429); expect(response.headers.get("cache-control")).toContain("no-store"); expect(f.provider.calls.requestPasswordReset).toHaveLength(0);
  });
});
