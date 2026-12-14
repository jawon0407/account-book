import "server-only";
import { z } from "zod";
import { NativeEntryStartSchema, NativeEntryRedeemSchema, NativeSessionTokenSchema } from "@account-book/contracts";
import { CoreBoundaryError, coreFailure, coreJson } from "../core/http-boundary.js";
import { nativeRequestUrl } from "../security/native-request.js";
import { createSessionSelector } from "../security/session-selector.js";
import { nativeBody } from "./native-boundary.js";
import type { NativeEntryService } from "./native-entry-service.js";
import type { NativeRateLimitPort, NativeRateOperation, NativeRateScope } from "./native-types.js";

export type EntryOperation = "start" | "redeem" | "availability" | "browser" | "callback";
/** Entry controller is deliberately separate from cookie-auth and bearer-session controllers. */
export class NativeEntryController {
  /** @param origin Configured HTTPS origin; never inferred from forwarded request headers. */
  public constructor(private readonly origin: URL, private readonly service: NativeEntryService, private readonly limiter: NativeRateLimitPort) {}
  /** Strict native POST boundary or narrowly scoped browser navigation; no mixed cookie/bearer authority. */
  public async handle(operation: EntryOperation, request: Request): Promise<Response> {
    try {
      if (operation === "browser" || operation === "callback") return await this.browser(operation, request);
      const url = nativeRequestUrl(request, this.origin);
      if (url.pathname !== `/api/native/auth/entry/${operation}` || url.search || request.headers.has("authorization")) throw new CoreBoundaryError("AUTH_CSRF_REJECTED", 403);
      if (request.method !== (operation === "availability" ? "GET" : "POST")) throw new CoreBoundaryError("AUTH_INVALID_CREDENTIALS", 405);
      if (operation === "availability") {
        if (request.body !== null) throw new CoreBoundaryError("AUTH_INVALID_CREDENTIALS", 400);
        return coreJson(this.service.availability());
      }
      const rate = operation === "start" ? "entryStart" : "entryRedeem";
      await this.limit(rate, "global", "all");
      const body = await nativeBody(request);
      if (operation === "start") {
        const parsed = NativeEntryStartSchema.safeParse(body);
        if (!parsed.success) throw new CoreBoundaryError("AUTH_INVALID_CREDENTIALS", 400);
        await this.limit(rate, "device", parsed.data.deviceId);
        if ("email" in parsed.data) await this.limit(rate, "email", parsed.data.email.toLowerCase());
        return coreJson(await this.service.start(parsed.data));
      }
      const parsed = NativeEntryRedeemSchema.safeParse(body);
      if (!parsed.success) throw new CoreBoundaryError("AUTH_OAUTH_TRANSACTION_INVALID", 400);
      await this.limit(rate, "device", parsed.data.deviceId);
      return coreJson(await this.service.redeem(parsed.data));
    } catch (error) {
      if (error instanceof CoreBoundaryError) return coreFailure(error.code, error.status);
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      if (code === "AUTH_RATE_LIMITED") return coreFailure(code, 429);
      if (code === "AUTH_INVALID_CREDENTIALS" || code === "AUTH_OAUTH_TRANSACTION_INVALID") return coreFailure(code, 400);
      if (code === "AUTH_EMAIL_VERIFICATION_REQUIRED") return coreFailure(code, 403);
      return coreFailure("AUTH_PROVIDER_UNAVAILABLE", 503);
    }
  }
  /** Browser cookie exists only for one OAuth attempt and never authorizes native API calls. */
  private async browser(operation: "browser" | "callback", request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "GET") throw new CoreBoundaryError("AUTH_INVALID_CREDENTIALS", 405);
    if (url.origin !== this.origin.origin || url.protocol !== "https:" || url.pathname !== `/api/auth/native/${operation}` || url.hash || request.headers.has("authorization")) throw new CoreBoundaryError("AUTH_CSRF_REJECTED", 403);
    await this.limit("entryBrowser", "global", "all");
    const id = url.searchParams.get("flowId");
    if (!id || !z.uuid().safeParse(id).success) throw new CoreBoundaryError("AUTH_OAUTH_TRANSACTION_INVALID", 400);
    const name = `__Host-native-entry-${id}`;
    const cookies = (request.headers.get("cookie") ?? "").split(";").map(part => part.trim()).filter(part => part.startsWith(`${name}=`));
    const selected = cookies.length === 1 ? NativeSessionTokenSchema.safeParse(cookies[0]!.slice(name.length + 1)) : null;
    let location: string, cookie: string;
    if (operation === "browser") {
      if ([...url.searchParams.keys()].some(key => !["flowId", "code"].includes(key) || url.searchParams.getAll(key).length !== 1)) throw new CoreBoundaryError("AUTH_OAUTH_TRANSACTION_INVALID", 400);
      const selector = createSessionSelector();
      location = await this.service.browser(id, url.searchParams.get("code") ?? "", selector);
      cookie = `${name}=${selector}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600`;
    } else {
      location = await this.service.callback(url.searchParams, selected?.success ? selected.data : null);
      cookie = `${name}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;
    }
    return new Response(null, { status: 303, headers: { Location: location, "Set-Cookie": cookie,
      "Cache-Control": "private, no-store", Pragma: "no-cache", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" } });
  }
  /** Persistent HMAC budgets protect both unauthenticated email requests and code guesses. */
  private async limit(operation: NativeRateOperation, scope: NativeRateScope, value: string) {
    if (!await this.limiter.consume(operation, scope, value)) throw new CoreBoundaryError("AUTH_RATE_LIMITED", 429);
  }
}
