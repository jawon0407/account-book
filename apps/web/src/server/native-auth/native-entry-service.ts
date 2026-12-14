import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { NativeAuthResponseSchema, NativeEntryStartSchema, NativeEntryRedeemSchema, NativeSessionTokenSchema,
  NATIVE_AUTH_RETURN_URI, type AuthProvider, type NativeEntryResult, type NativeEntryStarted } from "@account-book/contracts";
import type { EmailAuthService } from "../auth/email-auth-service.js";
import type { OAuthService } from "../auth/oauth-service.js";
import type { PasswordRecoveryService } from "../auth/password-recovery-service.js";
import { AuthProviderError, type AuthProviderPort } from "../auth/auth-provider-port.js";
import { createSessionSelector, hashSessionSelector } from "../security/session-selector.js";
import { derivePkceChallenge } from "../security/pkce.js";
import { encryptToken, decryptToken, type TokenKeyring } from "../security/token-envelope.js";
import type { SessionService } from "../session/session-service.js";
import type { NativeFlow, NativeFlowRepository } from "./native-flow-repository.js";
import type { NativeRegistration } from "./native-registration.js";

const Pair = z.object({ accessToken: z.string().min(1).max(16384), refreshToken: z.string().min(1).max(16384),
  userId: z.uuid(), supabaseSessionId: z.uuid(), issuedAtSeconds: z.number().int().positive(), accessTokenExpiresAt: z.iso.datetime() }).strict();
const Payload = z.object({ interaction: NativeSessionTokenSchema, authorizationUrl: z.url().optional(), pair: Pair.optional() }).strict();
type Secrets = z.infer<typeof Payload>;
type Dependencies = {
  origin: URL; keyring: TokenKeyring; flows: NativeFlowRepository; enabledProviders: readonly AuthProvider[];
  email: Pick<EmailAuthService, "signUp" | "confirmEmailProof">; registration: Pick<NativeRegistration, "stage">;
  oauth: Pick<OAuthService, "start" | "completeProof">;
  recovery: Pick<PasswordRecoveryService, "start" | "exchange" | "update">;
  sessions: Pick<SessionService, "create">; provider: Pick<AuthProviderPort, "signOut">;
  now(): Date; available: boolean;
};
/** Fixed error contains no callback, provider or credential values. */
function invalid(): never { throw new AuthProviderError("AUTH_OAUTH_TRANSACTION_INVALID"); }

/** Owns app-PKCE continuity; no web session is created or copied into a native session. */
export class NativeEntryService {
  /** @param deps Server-owned configuration and atomic persistence boundaries. */
  public constructor(private readonly deps: Dependencies) {}
  /** Availability is configuration, not a claim that a real provider smoke test passed. */
  public availability() {
    return { enabledProviders: this.deps.available ? [...this.deps.enabledProviders] : [], available: this.deps.available };
  }
  /** Sends email or creates a browser launch after persisting app proof. Passwords are never persisted. */
  public async start(value: unknown): Promise<NativeEntryStarted> {
    this.available();
    const parsed = NativeEntryStartSchema.safeParse(value);
    if (!parsed.success) invalid();
    const input = parsed.data;
    if (input.purpose === "oauth" && !this.deps.enabledProviders.includes(input.provider)) throw new AuthProviderError();
    const id = randomUUID(), interaction = createSessionSelector(), now = this.now();
    const expiresAt = new Date(now.getTime() + (input.purpose === "oauth" ? 10 : 15) * 60_000);
    const callback = this.callbackUrl(id);
    const secrets: Secrets = { interaction };
    let launch: string | null = null;
    if (input.purpose === "oauth") {
      const result = await this.deps.oauth.start(input.provider, { callbackBaseUrl: callback, interactionSelector: interaction,
        returnPath: "/app", intent: input.intent, now });
      secrets.authorizationUrl = result.authorizationUrl.href;
      launch = createSessionSelector();
    }
    await this.deps.flows.insert({ id, purpose: input.purpose, provider: input.purpose === "oauth" ? input.provider : null,
      deviceId: input.deviceId, challenge: input.challenge, state: input.state, expiresAt, phase: "pending",
      payload: this.encrypt(id, secrets), launchHash: launch ? hashSessionSelector(launch) : null });
    if (input.purpose === "sign_up") {
      const registrationTicket = await this.deps.registration.stage(input.email, input.name, input.nickname);
      await this.deps.email.signUp({ email: input.email, password: input.password },
        { emailRedirectUrl: callback, interactionSelector: interaction, now, registrationTicket });
    }
    if (input.purpose === "recovery") await this.deps.recovery.start(input.email,
      { passwordResetRedirectUrl: callback, interactionSelector: interaction, now }, input.name);
    const browser = new URL("/api/auth/native/browser", this.deps.origin);
    browser.searchParams.set("flowId", id);
    if (launch) browser.searchParams.set("code", launch);
    return { flowId: id, expiresAt: expiresAt.toISOString(), browserUrl: launch ? browser.href : null };
  }
  /** A one-time launch establishes an HttpOnly browser binding before leaving for the provider. */
  public async browser(flowId: string, code: string, browserSelector: string): Promise<string> {
    this.available();
    if (!z.uuid().safeParse(flowId).success || !NativeSessionTokenSchema.safeParse(code).success) invalid();
    const flow = await this.deps.flows.openBrowser(flowId, hashSessionSelector(code), hashSessionSelector(browserSelector), this.now());
    if (!flow) invalid();
    const url = new URL(this.secrets(flow).authorizationUrl ?? "invalid:");
    if (url.username || url.password || url.hash || (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) invalid();
    return url.href;
  }
  /** Callback consumes provider proof once and returns only an app-bound, two-minute redemption code. */
  public async callback(search: URLSearchParams, browserSelector: string | null): Promise<string> {
    this.available();
    const allowed = new Set(["flowId", "code", "state", "provider", "error", "error_code", "error_description"]);
    if ([...search.keys()].some(key => !allowed.has(key) || search.getAll(key).length !== 1)) invalid();
    const id = search.get("flowId");
    if (!id || !z.uuid().safeParse(id).success) invalid();
    const flow = await this.deps.flows.claimCallback(id, browserSelector ? hashSessionSelector(browserSelector) : null, this.now());
    if (!flow) invalid();
    const result = new URL(NATIVE_AUTH_RETURN_URI);
    result.searchParams.set("flowId", id); result.searchParams.set("state", flow.state);
    if (search.has("error")) { result.searchParams.set("error", "cancelled"); return result.href; }
    const secrets = this.secrets(flow), code = search.get("code");
    if (!code || code.length > 4096 || code.trim() !== code || Array.from(code).some(character => character.charCodeAt(0) <= 31 || character.charCodeAt(0) === 127)) invalid();
    if (flow.purpose === "oauth") {
      if (!flow.provider || search.get("provider") !== flow.provider || !this.deps.enabledProviders.includes(flow.provider)) invalid();
      const proof = await this.deps.oauth.completeProof({ provider: flow.provider, state: search.get("state") ?? "", code },
        { interactionSelector: secrets.interaction, now: this.now() });
      if (!("status" in proof)) {
        const { accessToken, refreshToken, userId, supabaseSessionId, issuedAtSeconds, accessTokenExpiresAt } = proof.pair;
        secrets.pair = { accessToken, refreshToken, userId, supabaseSessionId, issuedAtSeconds, accessTokenExpiresAt: accessTokenExpiresAt.toISOString() };
      }
    } else if (flow.purpose === "sign_up") {
      const proof = await this.deps.email.confirmEmailProof({ code }, { emailRedirectUrl: this.callbackUrl(id), interactionSelector: secrets.interaction, now: this.now() });
      // Email verification is not an app login; discard its temporary provider session.
      await this.deps.provider.signOut(proof.accessToken, proof.refreshToken);
    } else {
      await this.deps.recovery.exchange({ code }, { passwordResetRedirectUrl: this.callbackUrl(id), interactionSelector: secrets.interaction, now: this.now() });
    }
    delete secrets.authorizationUrl;
    const redeem = createSessionSelector();
    if (!await this.deps.flows.ready(id, this.encrypt(id, secrets), hashSessionSelector(redeem), this.now())) invalid();
    result.searchParams.set("code", redeem);
    return result.href;
  }
  /** Atomically consumes app proof, then performs the purpose-specific final operation without automatic retry. */
  public async redeem(value: unknown): Promise<NativeEntryResult> {
    this.available();
    const parsed = NativeEntryRedeemSchema.safeParse(value);
    if (!parsed.success) invalid();
    const input = parsed.data;
    const flow = await this.deps.flows.consume(input.flowId, hashSessionSelector(input.code), input.deviceId,
      derivePkceChallenge(input.verifier), input.password !== undefined, this.now());
    if (!flow) invalid();
    const secrets = this.secrets(flow);
    if (flow.purpose === "recovery") {
      await this.deps.recovery.update({ password: input.password! }, { passwordResetRedirectUrl: this.callbackUrl(flow.id),
        interactionSelector: secrets.interaction, now: this.now() });
      return { status: "password_updated" };
    }
    if (flow.purpose !== "oauth" || !secrets.pair) return { status: "sign_in_required" };
    if (!flow.provider || !this.deps.enabledProviders.includes(flow.provider)) invalid();
    const pair = { ...secrets.pair, accessTokenExpiresAt: new Date(secrets.pair.accessTokenExpiresAt) };
    const session = await this.deps.sessions.create(pair, this.now(), flow.deviceId);
    return { status: "authenticated", credential: NativeAuthResponseSchema.parse({ sessionToken: session.selector,
      session: { authenticated: true, userId: pair.userId, deviceId: flow.deviceId,
        refreshAt: new Date(session.accessTokenExpiresAt.getTime() - 60_000).toISOString() } }) };
  }
  /** Server-generated callback: request host and client return URLs never select the destination. */
  private callbackUrl(id: string) { const url = new URL("/api/auth/native/callback", this.deps.origin); url.searchParams.set("flowId", id); return url; }
  /** Record-bound encryption also prevents moving one flow's payload to another flow. */
  private encrypt(id: string, secrets: Secrets) { return encryptToken(JSON.stringify(Payload.parse(secrets)), { recordId: id, tokenKind: "recovery" }, this.deps.keyring); }
  /** Plaintext remains in request-local memory; no UI or HTTP response receives it. */
  private secrets(flow: NativeFlow): Secrets { return Payload.parse(JSON.parse(decryptToken(flow.payload, { recordId: flow.id, tokenKind: "recovery" }, this.deps.keyring))); }
  /** Unconfigured production application identity must not silently use the development callback. */
  private available() { if (!this.deps.available) throw new AuthProviderError(); }
  /** Fresh clock readings include provider latency; invalid clocks fail closed. */
  private now() { const now = this.deps.now(); if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new AuthProviderError(); return new Date(now); }
}
