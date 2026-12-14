import "server-only";
import { randomUUID } from "node:crypto";
import { NativeRegistrationNameSchema, NativeRegistrationNicknameSchema } from "@account-book/contracts";
import { z } from "zod";
import { decryptToken, encryptToken, type TokenKeyring } from "../security/token-envelope.js";

type Query = (sql: string, values: unknown[]) => Promise<{ rows: unknown[] }>;
const DeliveryRow = z.discriminatedUnion("policy", [
  z.object({ policy: z.literal("legacy"), ticket: z.null(), sealed: z.null() }).strict(),
  z.object({ policy: z.literal("named"), ticket: z.uuid(), sealed: z.unknown() }).strict(),
]);

/** Only the BFF stages account-bound identity or compares it. No cleartext registered name enters SQL or provider metadata. */
export class NativeRegistration {
  public constructor(private readonly query: Query, private readonly keys: TokenKeyring) {}

  /** Stage a one-time private ticket before signup; the provider gets only its unpredictable ID. */
  public async stage(email: string, name: string, nickname: string): Promise<string> {
    const ticket = randomUUID();
    const sealed = encryptToken(NativeRegistrationNameSchema.parse(name), { recordId: ticket, tokenKind: "registration-name" }, this.keys);
    await this.query("select app_private.stage_native_registration($1,$2,$3,$4::jsonb)",
      [ticket, email, NativeRegistrationNicknameSchema.parse(nickname), JSON.stringify(sealed)]);
    return ticket;
  }

  /** Only a confirmed, active account can receive mail; corrupted/ambiguous rows fail closed. */
  public async permitsRecovery(email: string, name?: string): Promise<boolean> {
    const { rows } = await this.query("select * from app_private.native_recovery_identity($1)", [email]);
    if (!rows.length) return false;
    try {
      if (rows.length !== 1) throw new Error("REGISTRATION_LOOKUP_INVALID");
      const row = DeliveryRow.parse(rows[0]);
      if (row.policy === "legacy") return true;
      if (name === undefined) return false;
      return decryptToken(row.sealed, { recordId: row.ticket, tokenKind: "registration-name" }, this.keys) === NativeRegistrationNameSchema.parse(name);
    } catch {
      // Corrupt individual records must not leak their account's existence or downgrade its protection.
      process.emitWarning("Registration identity unavailable.", { code: "REGISTRATION_IDENTITY_INVALID" });
      return false;
    }
  }
}
