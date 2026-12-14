import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UserDatabase } from "../../apps/api/src/core/user-database.js";
import { SourceMappingsRepository } from "../../apps/api/src/source-mappings/source-mappings.repository.js";
import type { CoreDatabase } from "./support/core-database.js";
import { seedUser, seedAccount } from "./support/core-fixtures.js";
import {
  CONSENT_URL,
  openNotificationConsentDatabase,
} from "./support/notification-consent-fixtures.js";

describe("source mapping capacity regressions with real PostgreSQL", () => {
  let db: CoreDatabase, pool: Pool;
  beforeAll(async () => {
    db = await openNotificationConsentDatabase(true);
    const password = randomBytes(24).toString("hex");
    await db.admin.query(
      `create role source_mapping_limits_runner login password '${password}' in role app_api`,
    );
    const url = new URL(CONSENT_URL);
    url.username = "source_mapping_limits_runner";
    url.password = password;
    pool = new Pool({ connectionString: url.href, max: 4 });
  });
  afterAll(async () => {
    await pool?.end();
    if (db) {
      await db.admin.query("drop role source_mapping_limits_runner");
      await db.close();
    }
  });
  /** 각 한도 검사를 독립 합성 회원으로 격리한다. */
  async function setup() {
    return { user: await seedUser(db.admin) };
  }
  it("rejects the 1001st mapping while keeping full-list reads and updates available", async () => {
    const a = await setup(),
      account = await seedAccount(db.admin, a.user);
    const mappings = new SourceMappingsRepository(new UserDatabase(pool));
    await db.admin.query(
      `insert into finance.notification_source_mappings(user_id,id,source_app,parser_version,account_id,enabled)
      select $1,gen_random_uuid(),'com.kbstar.kbbank','kb-v1',$2,false from generate_series(1,1000)`,
      [a.user, account],
    );
    const value = {
      id: randomUUID(),
      expectedVersion: 0,
      sourceApp: "com.kbstar.kbbank",
      parserVersion: "kb-v1" as const,
      accountId: account,
      accountSuffix: null,
      enabled: false,
    };
    await expect(mappings.save(a.user, value)).rejects.toMatchObject({
      code: "LEDGER_VALIDATION_FAILED",
      status: 400,
    });
    const rows = (await mappings.list(a.user)).items;
    expect(rows).toHaveLength(1000);
    const updated = await mappings.save(a.user, {
      ...value,
      id: rows[0]!.id,
      expectedVersion: rows[0]!.version,
      enabled: true,
    });
    expect(updated.enabled).toBe(true);
    expect((await mappings.list(a.user)).items).toHaveLength(1000);
  });
  it("serializes different mapping IDs at the final available slot", async () => {
    const a = await setup(),
      account = await seedAccount(db.admin, a.user);
    const mappings = new SourceMappingsRepository(new UserDatabase(pool));
    await db.admin.query(
      `insert into finance.notification_source_mappings(user_id,id,source_app,parser_version,account_id,enabled)
      select $1,gen_random_uuid(),'com.kbstar.kbbank','kb-v1',$2,false from generate_series(1,999)`,
      [a.user, account],
    );
    const result = await Promise.allSettled(
      [0, 1].map(() =>
        mappings.save(a.user, {
          id: randomUUID(),
          expectedVersion: 0,
          sourceApp: "com.kbstar.kbbank",
          parserVersion: "kb-v1",
          accountId: account,
          accountSuffix: null,
          enabled: false,
        }),
      ),
    );
    expect(result.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(result.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "LEDGER_VALIDATION_FAILED" },
    });
    expect((await mappings.list(a.user)).items).toHaveLength(1000);
  });
});
