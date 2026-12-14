import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asCoreRole } from "./support/core-database.js";
import { seedUser } from "./support/core-fixtures.js";
import { changeCollector, seedCollectorSession } from "./support/collector-fixtures.js";
import { changeConsent, openNotificationConsentDatabase, withConsentClient } from "./support/notification-consent-fixtures.js";
import { installReminderFixture } from "./support/reminder-fixtures.js";

describe("private reminder verdict on a single database snapshot", () => {
  let db: Awaited<ReturnType<typeof openNotificationConsentDatabase>>;
  beforeAll(async () => {
    db = await openNotificationConsentDatabase();
    await db.admin.query("set role app_consent_test_owner");
    try { await installReminderFixture(db.admin); }
    finally { await db.admin.query("reset role"); }
  });
  afterAll(async () => {await db?.close();});

  async function fixture() {
    const user = await seedUser(db.admin), id = await seedCollectorSession(db.admin,user);
    const hash = randomBytes(32);
    const {device_id: device,supabase_session_id: provider} = (await db.admin.query(
      "update app_private.auth_sessions set selector_hash=$1 where id=$2 returning device_id,supabase_session_id",[hash,id])).rows[0];
    await db.admin.query("insert into auth.sessions(id,user_id) values($1,$2)",[provider,user]);
    await withConsentClient(user, async c => {await changeCollector(c,id,0); await changeConsent(c,id,0);});
    await db.admin.query(`update app_private.auth_sessions set created_at=now()-interval '5 days',
      last_seen_at=now()-interval '3 days',access_token_expires_at=now()-interval '2 days' where id=$1`, [id]);
    const check = (args: unknown[] = [hash,user,device,1,1]) => asCoreRole(db.admin,"app_session_bff",undefined, async () =>
      (await db.admin.query("select app_private.reminder_allowed($1,$2,$3,$4,$5) as allowed",args)).rows[0].allowed);
    return {user,id,device,provider,hash,check};
  }

  it("allows an expired access token, without touching login state; all scope fields must match", async () => {
    const {user,id,device,hash,check} = await fixture();
    const snapshot = async () => (await db.admin.query("select to_jsonb(s) as row from app_private.auth_sessions s where id=$1",[id])).rows;
    const before = await snapshot();
    expect(await check()).toBe(true);
    expect(await snapshot()).toEqual(before);
    for (const args of [[randomBytes(32),user,device,1,1],[hash,randomUUID(),device,1,1],[hash,user,randomUUID(),1,1],
      [hash,user,device,2,1],[hash,user,device,1,2]]) expect(await check(args)).toBe(false);
    for (const role of ["anon","authenticated","service_role","app_api"]) {
      expect((await db.admin.query("select has_function_privilege($1,'app_private.reminder_allowed(bytea,uuid,uuid,integer,integer)','execute') as ok",[role])).rows[0].ok).toBe(false);
    }
  });

  it.each([
    "update app_private.auth_sessions set revoked_at=now() where id=$1",
    "update app_private.auth_sessions set revocation_pending_at=now() where id=$1",
    "update app_private.auth_sessions set selector_hash=decode(repeat('af',32),'hex') where id=$1",
    "update app_private.auth_sessions set last_seen_at=now()-interval '8 days',created_at=now()-interval '10 days' where id=$1",
    "update app_private.auth_sessions set absolute_expires_at=now() where id=$1",
    "update app_private.auth_sessions set client_channel='web',device_id=null where id=$1",
    "update app_private.collector_state set active_session_id=null where active_session_id=$1",
    "update app_private.notification_consent set withdrawn_at=now() where user_id=(select user_id from app_private.auth_sessions where id=$1)",
    "update app_private.notification_consent set notice_version='old' where user_id=(select user_id from app_private.auth_sessions where id=$1)",
    'update "user".users set deleted_at=now() where user_id=(select user_id from app_private.auth_sessions where id=$1)',
    "update auth.users set banned_until=now()+interval '1 day' where id=(select user_id from app_private.auth_sessions where id=$1)",
    "update auth.sessions set not_after=now() where id=(select supabase_session_id from app_private.auth_sessions where id=$1)",
    "delete from auth.sessions where id=(select supabase_session_id from app_private.auth_sessions where id=$1)",
  ])("denies stale or withdrawn authority: %s", async sql => {
    const {id,check} = await fixture();
    await db.admin.query(sql,[id]);
    expect(await check()).toBe(false);
  });
});
