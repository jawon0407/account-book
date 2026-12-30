import type { PoolClient } from "pg";
import { expect, it, vi } from "vitest";
import { UserDatabase } from "../core/user-database.js";
import { SourceMappingsRepository } from "./source-mappings.repository.js";

const userId = "11111111-1111-4111-8111-111111111111";
const legacyMapping = {
  id: "22222222-2222-4222-8222-222222222222",
  expectedVersion: 4,
  sourceApp: "com.kakao.talk",
  parserVersion: "financial-message-v1" as const,
  accountSuffix: "1234",
  accountId: "33333333-3333-4333-8333-333333333333",
  enabled: false,
};

function setup(
  oldSource = legacyMapping.sourceApp,
  oldParser = String(legacyMapping.parserVersion),
) {
  const oldRow = {
    id: legacyMapping.id,
    source_app: oldSource,
    parser_version: oldParser,
    account_suffix: legacyMapping.accountSuffix,
    account_id: legacyMapping.accountId,
    enabled: true,
    version: "4",
    updated_at: new Date("2026-12-18T00:00:00.000Z"),
  };
  const writes: { sql: string; values: unknown[] | undefined }[] = [];
  const query = vi.fn(async (sql: string, values?: unknown[]) => {
    if (sql.includes("is_active_user")) return { rows: [{ active: true }] };
    if (/^select .*notification_source_mappings.*for update$/.test(sql)) {
      return { rows: [oldRow] };
    }
    if (sql.startsWith("select archived_at")) return { rows: [{ archived_at: null }] };
    if (/^(insert into|update) finance\.notification_source_mappings/.test(sql)) {
      writes.push({ sql, values });
      return { rows: [{ ...oldRow, version: "5", enabled: false }] };
    }
    return { rows: [] };
  });
  const database = new UserDatabase({
    connect: async () => ({ query, release: vi.fn() }) as unknown as PoolClient,
  });
  return { repository: new SourceMappingsRepository(database), writes };
}

it("only disables the existing retired mapping and preserves its identity", async () => {
  const { repository, writes } = setup();
  await expect(repository.save(userId, legacyMapping)).resolves.toMatchObject({
    sourceApp: legacyMapping.sourceApp,
    parserVersion: legacyMapping.parserVersion,
    accountId: legacyMapping.accountId,
    accountSuffix: legacyMapping.accountSuffix,
    enabled: false,
    version: 5,
  });
  expect(writes).toEqual([{
    sql: "update finance.notification_source_mappings set enabled=false where user_id=$1 and id=$2 returning *",
    values: [userId, legacyMapping.id],
  }]);
});

it.each([
  { accountId: "44444444-4444-4444-8444-444444444444" },
  { accountSuffix: "4321" },
  { sourceApp: "com.android.shell", parserVersion: "kb-v1" as const },
])("rejects an identity change instead of disabling the mapping: %j", async patch => {
  const { repository, writes } = setup();
  await expect(repository.save(userId, { ...legacyMapping, ...patch }))
    .rejects.toMatchObject({ code: "LEDGER_VALIDATION_FAILED" });
  expect(writes).toEqual([]);
});

it("does not turn a bank mapping into a retired message mapping", async () => {
  const { repository, writes } = setup("com.kbstar.kbbank", "kb-v1");
  await expect(repository.save(userId, legacyMapping))
    .rejects.toMatchObject({ code: "LEDGER_VALIDATION_FAILED" });
  expect(writes).toEqual([]);
});
