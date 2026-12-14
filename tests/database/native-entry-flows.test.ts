import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresNativeFlowRepository } from "../../apps/web/src/server/persistence/postgres-native-flow-repository.js";
import { CORE_URL, openCoreDatabase, type CoreDatabase } from "./support/core-database.js";
import type { NativeFlow } from "../../apps/web/src/server/native-auth/native-flow-repository.js";
let database: CoreDatabase;
beforeAll(async () => {
  database = await openCoreDatabase();
  await database.admin.query(await readFile(new URL("../../supabase/migrations/20261111061658_native_entry_flows.sql", import.meta.url), "utf8"));
});
afterAll(async () => { await database?.close(); });
/** Real restricted BFF connection; each contender has independent transaction/session state. */
async function bff() { const client = new Client({ connectionString: CORE_URL }); await client.connect(); await client.query("set session authorization app_session_bff"); return client; }
/** Synthetic encrypted-envelope-shaped data exercises SQL transitions; service tests verify actual AES-GCM. */
function pending(purpose: NativeFlow["purpose"] = "oauth"): NativeFlow {
  return { id: randomUUID(), purpose, provider: purpose === "oauth" ? "google" : null, deviceId: randomUUID(), challenge: "A".repeat(43), state: "B".repeat(42) + "A",
    expiresAt: new Date(Date.now() + 600000), phase: "pending", payload: { version: 1, keyId: "test", iv: "iv", ciphertext: "ciphertext", tag: "tag" },
    launchHash: purpose === "oauth" ? randomBytes(32) : null };
}
describe("native entry PostgreSQL one-shot proof", () => {
  it("requires browser launch/cookie and consumes a correct redemption exactly once across connections", async () => {
    const first = await bff(), second = await bff();
    try {
      const a = new PostgresNativeFlowRepository((sql, values) => first.query(sql, values));
      const b = new PostgresNativeFlowRepository((sql, values) => second.query(sql, values));
      const flow = pending(), browser = randomBytes(32), code = randomBytes(32); await a.insert(flow);
      expect(await a.claimCallback(flow.id, null, new Date())).toBeNull();
      expect(await a.openBrowser(flow.id, randomBytes(32), browser, new Date())).toBeNull();
      expect(await a.openBrowser(flow.id, flow.launchHash!, browser, new Date())).not.toBeNull();
      expect(await a.claimCallback(flow.id, randomBytes(32), new Date())).toBeNull();
      expect(await a.claimCallback(flow.id, browser, new Date())).not.toBeNull();
      expect(await a.claimCallback(flow.id, browser, new Date())).toBeNull();
      expect(await a.ready(flow.id, flow.payload, code, new Date())).toBe(true);
      expect(await a.consume(flow.id, code, randomUUID(), flow.challenge, false, new Date())).toBeNull();
      expect(await a.consume(flow.id, code, flow.deviceId, "C".repeat(42) + "A", false, new Date())).toBeNull();
      expect(await a.consume(flow.id, code, flow.deviceId, flow.challenge, true, new Date())).toBeNull();
      const winners = await Promise.all([a, b].map(repo => repo.consume(flow.id, code, flow.deviceId, flow.challenge, false, new Date())));
      expect(winners.filter(Boolean)).toHaveLength(1);
      expect((await database.admin.query("select * from app_private.native_entry_flows where id=$1", [flow.id])).rows).toHaveLength(0);
    } finally { await first.end(); await second.end(); }
  });
  it("separates recovery from authentication and enforces exact expiry", async () => {
    const client = await bff();
    try {
      const repo = new PostgresNativeFlowRepository((sql, values) => client.query(sql, values));
      const flow = pending("recovery"), code = randomBytes(32); await repo.insert(flow);
      await repo.claimCallback(flow.id, null, new Date()); await repo.ready(flow.id, flow.payload, code, new Date());
      expect(await repo.consume(flow.id, code, flow.deviceId, flow.challenge, false, new Date())).toBeNull();
      const stored = await database.admin.query("select expires_at from app_private.native_entry_flows where id=$1", [flow.id]);
      expect(await repo.consume(flow.id, code, flow.deviceId, flow.challenge, true, stored.rows[0].expires_at)).toBeNull();
    } finally { await client.end(); }
  });
  it.each(["app_api", "anon", "authenticated", "service_role"])("denies flow access to %s", async role => {
    const client = new Client({ connectionString: CORE_URL }); await client.connect();
    try { await client.query(`set session authorization ${role}`); await expect(client.query("select * from app_private.native_entry_flows")).rejects.toMatchObject({ code: "42501" }); }
    finally { await client.end(); }
  });
});
