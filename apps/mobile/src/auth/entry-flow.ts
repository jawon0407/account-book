import { z } from "zod";
import { NativeDeviceIdSchema, NativeSessionTokenSchema, PasswordUpdateInputSchema, type AuthProvider, type NativeEntryStart } from "@account-book/contracts";
import type { NativeEntryClient } from "../api/native-entry-client";
import { ClientError, errorMessage } from "../api/client-error";
import type { SessionManager, SessionStorage } from "./session-manager";
import { parseAuthReturn } from "./auth-return";

export const ENTRY_KEY = "account-book.entry.v1";
const Pending = z.object({ origin: z.string(), deviceId: NativeDeviceIdSchema, verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/u),
  state: NativeSessionTokenSchema, purpose: z.enum(["sign_up", "recovery", "oauth"]), flowId: z.uuid(), expiresAt: z.iso.datetime() }).strict();
type PendingFlow = z.infer<typeof Pending>;
type Scope = { deviceId: string; generation: number };
type Intent = {
  [P in NativeEntryStart["purpose"]]: Omit<Extract<NativeEntryStart, { purpose: P }>, "deviceId" | "challenge" | "state">
}[NativeEntryStart["purpose"]];
export type EntryState = Readonly<{ screen: "login" | "sign_up" | "recovery" | "waiting" | "password" | "signup_complete" | "password_complete";
  busy: boolean; error: string | null; notice: string | null; providers: AuthProvider[]; available: boolean; loading: boolean }>;
type Dependencies = { api: Pick<NativeEntryClient, "availability" | "start" | "redeem">; origin: string; storage: SessionStorage;
  manager: Pick<SessionManager, "entryScope" | "acceptEntryCredential">;
  createVerifier(): string; challenge(value: string): Promise<string>; openBrowser(url: string): Promise<unknown>; now(): number };

/** Lifecycle owner for pre-auth flows. Secrets never enter render state and storage is serialized. */
export class EntryFlow {
  private state: EntryState = { screen: "login", busy: false, error: null, notice: null, providers: [], available: false, loading: true };
  private pending: PendingFlow | null = null;
  private scope: Scope | null = null;
  private code: string | null = null;
  private lastReturn: string | null = null;
  private epoch = 0;
  // Provider discovery belongs to the screen lifetime, not to a single sign-in attempt.
  private availabilityEpoch = 0;
  private tail: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  /** @param deps Pure ports keep secure-store and operating-system links testable without real provider accounts. */
  public constructor(private readonly deps: Dependencies) {}
  public snapshot = () => this.state;
  public subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  /** Restores only a same-origin/install signed-out flow. A reboot does not invent a verifier. */
  public async restore() {
    const epoch = ++this.epoch;
    const availabilityEpoch = ++this.availabilityEpoch;
    try {
      const scope = this.deps.manager.entryScope();
      const raw = await this.serial(() => this.deps.storage.get(ENTRY_KEY));
      if (epoch === this.epoch) {
        const parsed = Pending.safeParse(raw === null ? null : JSON.parse(raw));
        if (scope && parsed.success && parsed.data.origin === this.deps.origin && parsed.data.deviceId === scope.deviceId && Date.parse(parsed.data.expiresAt) > this.deps.now()) {
          this.pending = parsed.data; this.scope = scope;
          this.publish({ screen: "waiting", notice: "인증을 시작한 이 앱으로 돌아오는 링크를 열어 주세요." });
        } else if (raw !== null) await this.erase();
      }
    } catch { if (epoch === this.epoch) this.publish({ error: errorMessage(new ClientError("STORAGE")) }); }
    if (availabilityEpoch !== this.availabilityEpoch) return;
    try {
      const available = await this.deps.api.availability();
      if (availabilityEpoch === this.availabilityEpoch) this.publish({ providers: available.enabledProviders, available: available.available, loading: false });
    } catch {
      if (availabilityEpoch === this.availabilityEpoch) this.publish({ providers: [], available: false, loading: false,
        ...(epoch === this.epoch ? { error: "가입·복구 서비스 상태를 확인하지 못했어요. 다시 확인해 주세요." } : {}) });
    }
  }
  /** Screen changes have no network side effects and never implicitly grant notification consent. */
  public show(screen: "login" | "sign_up" | "recovery") { if (!this.state.busy) this.publish({ screen, error: null, notice: null }); }
  /** Begins one flow; password exists only in the caller and this request, never in pending storage. */
  public async start(intent: Intent) {
    if (this.state.busy || this.pending) return;
    const scope = this.deps.manager.entryScope();
    if (!scope || !this.state.available) return;
    const epoch = ++this.epoch;
    this.publish({ busy: true, error: null, notice: null });
    this.lastReturn = null;
    try {
      await this.erase();
      const verifier = this.deps.createVerifier();
      const [challenge, state] = await Promise.all([this.deps.challenge(verifier), this.deps.challenge(this.deps.createVerifier())]);
      this.check(epoch, scope);
      const input: NativeEntryStart = { ...intent, deviceId: scope.deviceId, challenge, state };
      const result = await this.deps.api.start(input);
      this.check(epoch, scope);
      const pending = Pending.parse({ origin: this.deps.origin, deviceId: scope.deviceId, verifier, state,
        purpose: intent.purpose, flowId: result.flowId, expiresAt: result.expiresAt });
      if (Date.parse(pending.expiresAt) <= this.deps.now()) throw new ClientError("AUTH_OAUTH_TRANSACTION_INVALID");
      await this.serial(() => this.deps.storage.set(ENTRY_KEY, JSON.stringify(pending)));
      this.check(epoch, scope);
      this.pending = pending; this.scope = scope;
      this.publish({ screen: "waiting", busy: false, notice: intent.purpose === "oauth" ? "시스템 브라우저에서 인증한 뒤 앱으로 돌아와 주세요." : "메일을 확인해 주세요.\n이 기기에서 링크를 열면 앱으로 돌아와요." });
      if (result.browserUrl) {
        const url = new URL(result.browserUrl);
        if (url.origin !== this.deps.origin || url.pathname !== "/api/auth/native/browser" || url.hash || url.username || url.password ||
          url.searchParams.get("flowId") !== result.flowId || !NativeSessionTokenSchema.safeParse(url.searchParams.get("code")).success ||
          [...url.searchParams.keys()].some(key => !["flowId", "code"].includes(key) || url.searchParams.getAll(key).length !== 1)) throw new ClientError("INVALID_RESPONSE");
        await this.deps.openBrowser(url.href);
      } else if (intent.purpose === "oauth") throw new ClientError("INVALID_RESPONSE");
    } catch (cause) {
      if (epoch === this.epoch) {
        await this.erase().catch(() => undefined);
        this.pending = null; this.scope = null;
        this.publish({ screen: "login", busy: false, error: errorMessage(cause) });
      }
    }
  }
  /** Rejects unsolicited/wrong-state links and serializes duplicate callback delivery. */
  public async acceptReturn(url: string) {
    if (this.state.busy || url === this.lastReturn) return;
    try {
      const result = parseAuthReturn(url), flow = this.pending, scope = this.scope;
      if (!flow || !scope || result.flowId !== flow.flowId || result.state !== flow.state || Date.parse(flow.expiresAt) <= this.deps.now()) throw new ClientError("AUTH_OAUTH_TRANSACTION_INVALID");
      this.check(this.epoch, scope);
      this.lastReturn = url;
      if (result.error) { await this.cancel(); this.publish({ notice: "인증을 취소했어요. 다시 시작할 수 있어요." }); return; }
      this.code = result.code!;
      if (flow.purpose === "recovery") this.publish({ screen: "password", error: null, notice: "2분 안에 새 비밀번호를 저장해 주세요. 저장하면 기존 로그인은 만료돼요." });
      else await this.finish();
    } catch (cause) { this.publish({ error: errorMessage(cause) }); }
  }
  /** Password update consumes the same app proof; a recovery link never authenticates the app. */
  public async finish(password?: string) {
    if (this.state.busy || !this.pending || !this.scope || !this.code) return;
    if (this.pending.purpose === "recovery" && !PasswordUpdateInputSchema.safeParse({ password }).success) {
      this.publish({ error: "새 비밀번호는 12자 이상, 1,024자 이하로 입력해 주세요." }); return;
    }
    const flow = this.pending, scope = this.scope, code = this.code, epoch = this.epoch;
    this.publish({ busy: true, error: null });
    try {
      this.check(epoch, scope);
      // Erase before a one-shot network operation. An uncertain response must restart, never replay on process restart.
      await this.erase();
      this.check(epoch, scope);
      const result = await this.deps.api.redeem({ flowId: flow.flowId, deviceId: scope.deviceId, verifier: flow.verifier, code, ...(password === undefined ? {} : { password }) });
      if (epoch === this.epoch) { this.pending = null; this.code = null; this.scope = null; }
      if (result.status === "authenticated") {
        // The manager revokes out-of-scope credentials; email proof must never become a device login.
        await this.deps.manager.acceptEntryCredential(result.credential,
          epoch === this.epoch && flow.purpose === "oauth" ? scope : { ...scope, generation: -1 });
        if (epoch === this.epoch && flow.purpose === "oauth") this.publish({ screen: "login", error: null, notice: null });
      } else {
        this.check(epoch, scope);
        if (flow.purpose === "recovery" && result.status === "password_updated")
          this.publish({ screen: "password_complete", notice: null });
        else if (flow.purpose === "sign_up" && result.status === "sign_in_required")
          this.publish({ screen: "signup_complete", notice: null });
        else if (flow.purpose === "oauth" && result.status === "sign_in_required")
          this.publish({ screen: "login", notice: "인증을 마쳤어요. 이제 로그인해 주세요." });
        else throw new ClientError("INVALID_RESPONSE");
      }
    } catch (cause) {
      if (epoch === this.epoch) {
        this.pending = null; this.code = null; this.scope = null;
        this.publish({ screen: "login", error: errorMessage(cause), notice: "완료 여부가 불확실하면 새 비밀번호로 로그인해 보거나 인증을 처음부터 다시 시작해 주세요." });
      }
    } finally { if (epoch === this.epoch) this.publish({ busy: false }); }
  }
  /** Cancellation/login generation changes invalidate late responses and remove the verifier. */
  public async cancel() {
    ++this.epoch; this.pending = null; this.scope = null; this.code = null;
    this.publish({ screen: "login", busy: false, error: null, notice: null });
    try { await this.erase(); return true; }
    catch { this.publish({ error: errorMessage(new ClientError("STORAGE")) }); return false; }
  }
  private check(epoch: number, scope: Scope) {
    const current = this.deps.manager.entryScope();
    if (epoch !== this.epoch || !current || current.generation !== scope.generation || current.deviceId !== scope.deviceId) throw new ClientError("SESSION_CHANGED");
  }
  private erase() { return this.serial(() => this.deps.storage.remove(ENTRY_KEY)); }
  private serial<T>(action: () => Promise<T>): Promise<T> { const next = this.tail.then(action, action); this.tail = next.catch(() => undefined); return next; }
  private publish(patch: Partial<EntryState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(listener => listener()); }
}
