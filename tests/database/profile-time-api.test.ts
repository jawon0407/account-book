import { randomUUID } from "node:crypto";
import { residenceCountries, zonesForCountry } from "@account-book/contracts";
import { afterAll, beforeAll, expect, it } from "vitest";
import { timeApiFixture } from "./support/time-api-fixture.js";
import { seedUser } from "./support/core-fixtures.js";
import { asCoreRole, EXISTING_USER } from "./support/core-database.js";

let db: Awaited<ReturnType<typeof timeApiFixture>>;
beforeAll(async () => { db = await timeApiFixture(); });
afterAll(async () => { await db?.close(); });

it("only offers residence time zones that PostgreSQL can store", async () => {
  const zones = [...new Set(residenceCountries.flatMap(({ code }) => zonesForCountry(code)))];
  const unsupported = await db.admin.query(
    'select zone from unnest($1::text[]) as choices(zone) where not "user".is_ledger_time_zone(zone)',
    [zones],
  );
  expect(unsupported.rows).toEqual([]);
});

it("allows nickname-only edits and legacy timezone updates without guessing a country", async () => {
  const user = await seedUser(db.admin);
  expect(await db.profiles.get(EXISTING_USER)).toMatchObject({ residenceCountry: null, residenceRequired: false });
  expect(await db.profiles.get(user)).toMatchObject({ residenceCountry: null, residenceRequired: true });
  expect(await db.profiles.update(user, { expectedVersion: 1, nickname: "합성 이름" }))
    .toMatchObject({ nickname: "합성 이름", residenceCountry: null, residenceRequired: true, version: 2 });
  expect(await db.profiles.update(user, { expectedVersion: 2, ledgerTimeZone: "Asia/Seoul" }))
    .toMatchObject({ ledgerTimeZone: "Asia/Seoul", residenceCountry: null, residenceRequired: true, version: 3 });
});

it("only changes a stored country explicitly and rejects a legacy cross-country timezone atomically", async () => {
  const user = await seedUser(db.admin);
  expect(await db.profiles.update(user, { expectedVersion: 1, residenceCountry: "US", ledgerTimeZone: "America/New_York" }))
    .toMatchObject({ residenceCountry: "US", residenceRequired: false, ledgerTimeZone: "America/New_York", version: 2 });
  expect(await db.profiles.update(user, { expectedVersion: 2, ledgerTimeZone: "america/chicago" }))
    .toMatchObject({ residenceCountry: "US", ledgerTimeZone: "America/Chicago", version: 3 });
  await expect(db.profiles.update(user, { expectedVersion: 3, ledgerTimeZone: "Asia/Seoul" }))
    .rejects.toMatchObject({ code: "PROFILE_VALIDATION_FAILED", status: 400 });
  expect(await db.profiles.get(user)).toMatchObject({ residenceCountry: "US", ledgerTimeZone: "America/Chicago", version: 3 });
  expect(await db.profiles.update(user, { expectedVersion: 3, residenceCountry: "KR", ledgerTimeZone: "Asia/Seoul" }))
    .toMatchObject({ residenceCountry: "KR", ledgerTimeZone: "Asia/Seoul", version: 4 });
  expect((await db.admin.query('select 1 from "user".ledger_time_history where user_id=$1', [user])).rowCount).toBe(3);
});

it("exposes only the owner's currently verified email through the narrow app_api grant", async () => {
  const confirmed = await seedUser(db.admin), unconfirmed = await seedUser(db.admin);
  await db.admin.query("update auth.users set email=$2, email_confirmed_at=now() where id=$1", [confirmed, "confirmed@example.test"]);
  await db.admin.query("update auth.users set email=$2 where id=$1", [unconfirmed, "unconfirmed@example.test"]);
  expect(await db.profiles.get(confirmed)).toMatchObject({ verifiedEmail: "confirmed@example.test" });
  expect(await db.profiles.get(unconfirmed)).toMatchObject({ verifiedEmail: null });
  const { rows: [permissions] } = await db.admin.query(`select
    has_column_privilege('app_api','auth.users','email','SELECT') as direct_email,
    has_function_privilege('app_api','"user".own_verified_email()','EXECUTE') as api,
    has_function_privilege('anon','"user".own_verified_email()','EXECUTE') as anon,
    has_function_privilege('authenticated','"user".own_verified_email()','EXECUTE') as authenticated,
    has_function_privilege('service_role','"user".own_verified_email()','EXECUTE') as service_role,
    has_function_privilege('app_session_bff','"user".own_verified_email()','EXECUTE') as bff`);
  expect(permissions).toEqual({ direct_email: false, api: true, anon: false, authenticated: false, service_role: false, bff: false });
  const read = async () => (await db.admin.query('select "user".own_verified_email() as email')).rows[0].email;
  expect(await asCoreRole(db.admin, "app_api", undefined, read)).toBeNull();
  await db.admin.query('update "user".users set deleted_at=now() where user_id=$1', [confirmed]);
  expect(await asCoreRole(db.admin, "app_api", confirmed, read)).toBeNull();
});

it("sets the first residence explicitly and changes nickname/timezone in one version", async () => {
  // Real pre-migration account: legacy clients can still edit without fabricating a country.
  const user = EXISTING_USER;
  expect(await db.profiles.get(user)).toMatchObject({ ledgerTimeZone: null, version: 1 });
  expect(await db.profiles.update(user, { expectedVersion: 1, nickname: "합성 이름", ledgerTimeZone: "Asia/Seoul" }))
    .toMatchObject({ nickname: "합성 이름", ledgerTimeZone: "Asia/Seoul", version: 2 });
  expect(await db.profiles.update(user, { expectedVersion: 2, ledgerTimeZone: "UTC" }))
    .toMatchObject({ nickname: "합성 이름", ledgerTimeZone: "UTC", version: 3 });
  const rows = (await db.admin.query('select * from "user".ledger_time_history where user_id=$1 order by revision', [user])).rows;
  expect(rows).toHaveLength(2); expect(rows[0].effective_from).toBeNull();
  expect(rows[1].effective_from).toEqual(rows[1].created_at);
});
it("keeps unchanged settings without duplicate history and rejects competing versions atomically", async () => {
  const user = await seedUser(db.admin);
  await db.profiles.update(user, { expectedVersion: 1, residenceCountry:"KR", ledgerTimeZone: "Asia/Seoul" });
  await db.profiles.update(user, { expectedVersion: 2, residenceCountry:"KR", ledgerTimeZone: "Asia/Seoul" });
  expect((await db.admin.query('select * from "user".ledger_time_history where user_id=$1', [user])).rowCount).toBe(1);
  const results = await Promise.allSettled([["GB","Europe/London"], ["US","America/Los_Angeles"]].map(([residenceCountry,ledgerTimeZone]) => db.profiles.update(user, { expectedVersion: 3, residenceCountry,ledgerTimeZone })));
  expect(results.filter(x => x.status === "fulfilled")).toHaveLength(1);
  expect(results.find(x => x.status === "rejected")).toMatchObject({ reason: { code: "PROFILE_VERSION_CONFLICT" } });
  expect((await db.admin.query('select * from "user".ledger_time_history where user_id=$1', [user])).rowCount).toBe(2);
});
it("validates at repository entry and isolates owners/missing/deleted profiles", async () => {
  const user = await seedUser(db.admin), other = await seedUser(db.admin);
  await db.profiles.update(user, { expectedVersion: 1, residenceCountry:"GH", ledgerTimeZone: "Africa/Accra" });
  expect((await db.profiles.get(other)).ledgerTimeZone).toBeNull();
  await expect(db.profiles.update(user, { expectedVersion: 2, ledgerTimeZone: "invalid" })).rejects.toMatchObject({ code: "PROFILE_VALIDATION_FAILED" });
  expect((await db.profiles.get(user)).version).toBe(2);
  await db.admin.query('update "user".users set deleted_at=now() where user_id=$1', [user]);
  for (const id of [user, randomUUID()]) await expect(db.profiles.update(id, { expectedVersion: 2, ledgerTimeZone: "UTC" })).rejects.toMatchObject({ status: 401 });
});
it.each(["America/Nowhere", "Asia/../UTC", "GMT0", "PST8PDT", "AAA1/BBB", "Asia/Seoul+09", "+09:00", "UTC "])("rejects non-IANA or unknown DB zone %s", async zone => {
  expect((await db.admin.query('select "user".is_ledger_time_zone($1) as valid', [zone])).rows[0].valid).toBe(false);
});
