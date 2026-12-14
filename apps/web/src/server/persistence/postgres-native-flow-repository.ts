import { z } from "zod";
import { AuthProviderSchema, NativeDeviceIdSchema, NativeSessionTokenSchema } from "@account-book/contracts";
import type { NativeFlow, NativeFlowRepository } from "../native-auth/native-flow-repository.js";
import type { TokenEnvelope } from "../security/token-envelope.js";

type Query = (sql: string, values: unknown[]) => Promise<{ rows: unknown[] }>;
const Row = z.object({
  id: z.uuid(), purpose: z.enum(["sign_up", "recovery", "oauth"]), provider: AuthProviderSchema.nullable(),
  device_id: NativeDeviceIdSchema, challenge: NativeSessionTokenSchema, return_state: NativeSessionTokenSchema,
  expires_at: z.date(), phase: z.enum(["pending", "browsing", "exchanging", "ready", "consumed"]),
  encrypted_payload: z.object({ version: z.literal(1), keyId: z.string(), iv: z.string(), ciphertext: z.string(), tag: z.string() }).strict(),
  launch_hash: z.instanceof(Uint8Array).nullable(),
});
/** Validates persisted metadata before exposing a server-only flow. AES-GCM validates payload separately. */
function row(rows: unknown[]): NativeFlow | null {
  if (!rows.length) return null;
  if (rows.length !== 1) throw new Error("NATIVE_FLOW_INVALID");
  const data = Row.parse(rows[0]);
  return { id: data.id, purpose: data.purpose, provider: data.provider, deviceId: data.device_id,
    challenge: data.challenge, state: data.return_state, expiresAt: data.expires_at, phase: data.phase,
    payload: data.encrypted_payload, launchHash: data.launch_hash };
}
/** BFF-only SQL; no authenticated/anon grants or provider-token plaintext columns. */
export class PostgresNativeFlowRepository implements NativeFlowRepository {
  /** @param query Dedicated BFF database role, not the browser or financial API role. */
  public constructor(private readonly query: Query) {}
  /** Bounded cleanup removes expired temporary credentials while inserting a fresh flow. */
  public async insert(flow: NativeFlow): Promise<void> {
    await this.query(`with expired as (
      select id from app_private.native_entry_flows where expires_at <= clock_timestamp() order by expires_at limit 500
    ), cleanup as (delete from app_private.native_entry_flows f using expired e where f.id=e.id)
    insert into app_private.native_entry_flows(id,purpose,provider,device_id,challenge,return_state,expires_at,phase,encrypted_payload,launch_hash)
    values($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9)`,
    [flow.id, flow.purpose, flow.provider, flow.deviceId, flow.challenge, flow.state, flow.expiresAt, JSON.stringify(flow.payload), flow.launchHash]);
  }
  /** Consumes a launch link and binds its future callback to a fresh HttpOnly browser cookie. */
  public async openBrowser(id: string, launchHash: Uint8Array, browserHash: Uint8Array, now: Date) {
    return row((await this.query(`update app_private.native_entry_flows set phase='browsing',browser_hash=$3,launch_hash=null
      where id=$1 and launch_hash=$2 and purpose='oauth' and phase='pending' and expires_at>$4 returning *`, [id, launchHash, browserHash, now])).rows);
  }
  /** Claims once before provider code exchange. Email proof is app-PKCE-bound; OAuth also needs its browser cookie. */
  public async claimCallback(id: string, browserHash: Uint8Array | null, now: Date) {
    return row((await this.query(`update app_private.native_entry_flows set phase='exchanging',browser_hash=null
      where id=$1 and expires_at>$3 and ((purpose='oauth' and phase='browsing' and browser_hash=$2)
        or (purpose in ('sign_up','recovery') and phase='pending')) returning *`, [id, browserHash, now])).rows);
  }
  /** A successful provider exchange yields a short-lived code, never a native session in a redirect. */
  public async ready(id: string, payload: TokenEnvelope, codeHash: Uint8Array, now: Date) {
    const result = await this.query(`update app_private.native_entry_flows set phase='ready',encrypted_payload=$2,code_hash=$3,
      expires_at=least(expires_at,$4::timestamptz + interval '2 minutes')
      where id=$1 and phase='exchanging' and expires_at>$4 returning id`, [id, JSON.stringify(payload), codeHash, now]);
    return result.rows.length === 1;
  }
  /** Proof, install, purpose and expiry are compared by the same UPDATE that consumes and erases the payload. */
  public async consume(id: string, codeHash: Uint8Array, deviceId: string, challenge: string, recovery: boolean, now: Date) {
    // DELETE ... RETURNING is the one-shot claim and removes temporary credentials immediately.
    return row((await this.query(`delete from app_private.native_entry_flows
      where id=$1 and code_hash=$2 and device_id=$3 and challenge=$4 and (purpose='recovery')=$5
      and phase='ready' and expires_at>$6 returning *`, [id, codeHash, deviceId, challenge, recovery, now])).rows);
  }
}
