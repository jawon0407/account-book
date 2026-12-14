import { randomBytes } from "node:crypto";
import { FakeAuthProvider } from "../auth/fake-auth-provider.js";
import { EmailAuthService } from "../auth/email-auth-service.js";
import { OAuthService } from "../auth/oauth-service.js";
import { PasswordRecoveryService } from "../auth/password-recovery-service.js";
import { SessionService } from "../session/session-service.js";
import type { AuthRepository, EmailConfirmationTransactionRecord, OAuthTransactionRecord, RecoveryTransactionRecord, NewSessionRecord } from "../persistence/auth-repository.js";
import type { NativeFlow, NativeFlowRepository } from "./native-flow-repository.js";
import { NativeEntryService } from "./native-entry-service.js";
import type { TokenEnvelope } from "../security/token-envelope.js";
import { derivePkceChallenge } from "../security/pkce.js";

const equal = (a: Uint8Array | null, b: Uint8Array | null) => a !== null && b !== null && Buffer.from(a).equals(Buffer.from(b));
/** Test-only persistence double; production concurrency is covered separately against PostgreSQL. */
class FlowMemory implements NativeFlowRepository {
  public rows = new Map<string, NativeFlow & { browserHash?: Uint8Array; codeHash?: Uint8Array }>();
  public async insert(flow: NativeFlow) { this.rows.set(flow.id, flow); }
  public async openBrowser(id: string, launch: Uint8Array, browser: Uint8Array, now: Date) {
    const row = this.rows.get(id);
    if (!row || row.phase !== "pending" || row.expiresAt <= now || row.purpose !== "oauth" || !equal(row.launchHash, launch)) return null;
    const next = { ...row, phase: "browsing" as const, browserHash: browser, launchHash: null }; this.rows.set(id, next); return next;
  }
  public async claimCallback(id: string, browser: Uint8Array | null, now: Date) {
    const row = this.rows.get(id);
    if (!row || row.expiresAt <= now || (row.purpose === "oauth" ? row.phase !== "browsing" || !equal(row.browserHash ?? null, browser) : row.phase !== "pending")) return null;
    const next = { ...row, phase: "exchanging" as const }; this.rows.set(id, next); return next;
  }
  public async ready(id: string, payload: TokenEnvelope, codeHash: Uint8Array, now: Date) {
    const row = this.rows.get(id);
    if (!row || row.phase !== "exchanging" || row.expiresAt <= now) return false;
    this.rows.set(id, { ...row, phase: "ready", payload, codeHash, expiresAt: new Date(Math.min(row.expiresAt.getTime(), now.getTime() + 120000)) }); return true;
  }
  public async consume(id: string, hash: Uint8Array, deviceId: string, challenge: string, recovery: boolean, now: Date) {
    const row = this.rows.get(id);
    if (!row || row.phase !== "ready" || row.expiresAt <= now || !equal(row.codeHash ?? null, hash) || row.deviceId !== deviceId || row.challenge !== challenge || (row.purpose === "recovery") !== recovery) return null;
    this.rows.delete(id); return row;
  }
}
/** Real email/OAuth/recovery/session services and encryption with only provider/network/DB substituted. */
export function entryFixture() {
  let now = new Date("2026-11-11T00:00:00Z");
  const provider = new FakeAuthProvider(), flows = new FlowMemory();
  const keyring = { currentKeyId: "test", keys: new Map([["test", randomBytes(32)]]) };
  const userId = "11111111-1111-4111-8111-111111111111", deviceId = "22222222-2222-4222-8222-222222222222";
  const pair = { userId, supabaseSessionId: "33333333-3333-4333-8333-333333333333", accessToken: "provider-access-do-not-leak",
    refreshToken: "provider-refresh-do-not-leak", issuedAtSeconds: now.getTime() / 1000, accessTokenExpiresAt: new Date(now.getTime() + 3600000),
    user: { id: userId, email: "synthetic@example.test", emailVerified: true } };
  provider.confirmationResult = pair; provider.oauthExchangeResult = pair;
  provider.oauthStartResult = { authorizationUrl: new URL("https://provider.example/authorize") };
  provider.recoveryResult = pair;
  const emails = new Map<string, EmailConfirmationTransactionRecord>(), oauths = new Map<string, OAuthTransactionRecord>(), recoveries = new Map<string, RecoveryTransactionRecord>();
  const sessions: NewSessionRecord[] = []; let revokedUser: string | null = null;
  const key = (value: Uint8Array) => Buffer.from(value).toString("hex");
  const repository = {
    createSession: async (input: NewSessionRecord) => { sessions.push(input); return true; },
    createEmailConfirmationTransaction: async (input: EmailConfirmationTransactionRecord) => { emails.set(key(input.interactionHash), input); },
    claimEmailConfirmationTransaction: async (hash: Uint8Array, at: Date) => { const row = emails.get(key(hash)); if (!row || row.consumedAt || row.expiresAt <= at) return null; const next = { ...row, consumedAt: at }; emails.set(key(hash), next); return next; },
    createOAuthTransaction: async (input: OAuthTransactionRecord) => { oauths.set(key(input.interactionHash), input); },
    claimOAuthTransaction: async (input: { interactionHash: Uint8Array; stateHash: Uint8Array; provider: string; now: Date }) => {
      const row = oauths.get(key(input.interactionHash)); if (!row || row.consumedAt || row.expiresAt <= input.now || row.provider !== input.provider || !equal(row.stateHash, input.stateHash)) return null;
      const next = { ...row, consumedAt: input.now }; oauths.set(key(input.interactionHash), next); return next;
    },
    createRecoveryTransaction: async (input: RecoveryTransactionRecord) => { recoveries.set(key(input.interactionHash), input); },
    claimRecoveryExchange: async (hash: Uint8Array, at: Date) => {
      const row = recoveries.get(key(hash)); if (!row || row.exchangeClaimedAt || row.expiresAt <= at) return null;
      const next = { ...row, exchangeClaimedAt: at }; recoveries.set(key(hash), next); return next;
    },
    promoteRecoveryExchange: async (input: { transactionId: string; userId: string; encryptedRecoveryToken: TokenEnvelope; now: Date }) => {
      const found = [...recoveries.entries()].find(([, value]) => value.id === input.transactionId); if (!found) return false;
      recoveries.set(found[0], { ...found[1], userId: input.userId, encryptedPkceVerifier: null, encryptedRecoveryToken: input.encryptedRecoveryToken, exchangedAt: input.now }); return true;
    },
    claimRecoveryPasswordUpdate: async (hash: Uint8Array, at: Date) => {
      const row = recoveries.get(key(hash)); if (!row || !row.exchangedAt || row.passwordUpdateClaimedAt || row.expiresAt <= at) return null;
      const next = { ...row, passwordUpdateClaimedAt: at }; recoveries.set(key(hash), next); return next;
    },
    consumeRecoveryAndRevokeSessions: async (input: { transactionId: string; userId: string; now: Date }) => {
      const found = [...recoveries.entries()].find(([, value]) => value.id === input.transactionId); if (!found || found[1].consumedAt) return false;
      recoveries.set(found[0], { ...found[1], consumedAt: input.now, encryptedRecoveryToken: null }); revokedUser = input.userId; return true;
    },
  } as unknown as AuthRepository;
  const webSessions = { create: async () => { throw new Error("WEB_SESSION_MUST_NOT_BE_CREATED"); } };
  // Real PostgreSQL claim/verification triggers are covered in the database suite; do not contact a real mailbox here.
  const registered = new Map<string, { name: string; nickname: string }>();
  let staged: { email: string; name: string; nickname: string } | undefined;
  const registration = {
    stage: async (email: string, name: string, nickname: string) => { staged = { email, name, nickname }; return "99999999-2222-4222-8222-222222222222"; },
    permitsRecovery: async (email: string, name?: string) => email === pair.user.email && (!registered.has(userId) || registered.get(userId)?.name === name),
  };
  const confirm = provider.confirmEmail.bind(provider);
  provider.confirmEmail = async input => {
    const verified = await confirm(input);
    if (staged && verified.user.emailVerified && verified.user.email === staged.email)
      registered.set(verified.userId, { name: staged.name, nickname: staged.nickname });
    return verified;
  };
  const service = new NativeEntryService({ origin: new URL("https://ledger.example"), keyring, flows, registration,
    email: new EmailAuthService(provider, webSessions, repository, keyring, undefined, undefined, () => now),
    oauth: new OAuthService(repository, provider, webSessions, keyring, undefined, undefined, undefined, () => now),
    recovery: new PasswordRecoveryService(repository, provider, keyring, registration),
    sessions: new SessionService(repository, keyring, async () => pair, undefined, () => now, "android"),
    provider, enabledProviders: ["google"], available: true, now: () => now });
  const verifier = "a".repeat(64), state = "A".repeat(43), browser = "B".repeat(42) + "A";
  const proof = { deviceId, challenge: derivePkceChallenge(verifier), state };
  return { service, provider, flows, registered, sessions, pair, deviceId, verifier, state, browser, proof, revoked: () => revokedUser,
    advance: (ms: number) => { now = new Date(now.getTime() + ms); },
    callback: () => new URL(provider.calls.startOAuth.at(-1)!.redirectUrl),
  };
}
