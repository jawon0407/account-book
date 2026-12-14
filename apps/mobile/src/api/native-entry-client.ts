import { z } from "zod";
import { NativeEntryAvailabilitySchema, NativeEntryStartSchema, NativeEntryStartedSchema, NativeEntryRedeemSchema,
  NativeEntryResultSchema, type NativeEntryStart, type NativeEntryRedeem } from "@account-book/contracts";
import { ClientError } from "./client-error";
type Call = <T>(path: string, method: "GET" | "POST", schema: z.ZodType<T>, token?: string, body?: unknown) => Promise<T>;
/** No cookies, bearer token or caller-selected path enters unauthenticated entry operations. */
export class NativeEntryClient {
  /** @param call NativeClient's bounded HTTPS transport. */
  public constructor(private readonly call: Call) {}
  /** Returns enabled buttons only; provider readiness is not inferred from a successful response. */
  public availability() { return this.call("auth/entry/availability", "GET", NativeEntryAvailabilitySchema); }
  /** Validates purpose and PKCE proof before sending the password transiently over HTTPS. */
  public start(input: NativeEntryStart) {
    const parsed = NativeEntryStartSchema.safeParse(input);
    if (!parsed.success) return Promise.reject(new ClientError("AUTH_INVALID_CREDENTIALS"));
    return this.call("auth/entry/start", "POST", NativeEntryStartedSchema, undefined, parsed.data);
  }
  /** Never retries one-time redemption, including when the response is lost. */
  public redeem(input: NativeEntryRedeem) {
    const parsed = NativeEntryRedeemSchema.safeParse(input);
    if (!parsed.success) return Promise.reject(new ClientError("AUTH_OAUTH_TRANSACTION_INVALID"));
    return this.call("auth/entry/redeem", "POST", NativeEntryResultSchema, undefined, parsed.data);
  }
}
