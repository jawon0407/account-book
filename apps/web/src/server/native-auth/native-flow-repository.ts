import type { AuthProvider, NativeEntryStart } from "@account-book/contracts";
import type { TokenEnvelope } from "../security/token-envelope.js";

/** Credentials live only in encrypted payload; browser/code selectors are stored as hashes. */
export type NativeFlow = Readonly<{
  id: string; purpose: NativeEntryStart["purpose"]; provider: AuthProvider | null;
  deviceId: string; challenge: string; state: string; expiresAt: Date;
  phase: "pending" | "browsing" | "exchanging" | "ready" | "consumed";
  payload: TokenEnvelope; launchHash: Uint8Array | null;
}>;
/** Each transition must compare and change its phase atomically; reads alone never authorize redemption. */
export interface NativeFlowRepository {
  insert(flow: NativeFlow): Promise<void>;
  openBrowser(id: string, launchHash: Uint8Array, browserHash: Uint8Array, now: Date): Promise<NativeFlow | null>;
  claimCallback(id: string, browserHash: Uint8Array | null, now: Date): Promise<NativeFlow | null>;
  ready(id: string, payload: TokenEnvelope, codeHash: Uint8Array, now: Date): Promise<boolean>;
  consume(id: string, codeHash: Uint8Array, deviceId: string, challenge: string, recovery: boolean, now: Date): Promise<NativeFlow | null>;
}
