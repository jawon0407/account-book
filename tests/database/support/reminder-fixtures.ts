import { Client } from "pg";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { CORE_URL } from "./core-database.js";
import { seedUser } from "./core-fixtures.js";
import { changeCollector, seedCollectorSession, withCollectorClient } from "./collector-fixtures.js";
import { changeConsent } from "./notification-consent-fixtures.js";

/** Disposable stacks use a minimal fake Auth schema. A provider session must still be explicitly present. */
export async function installReminderFixture(admin: Client) {
  await admin.query(`create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
    alter table auth.users add column banned_until timestamptz, add column deleted_at timestamptz`);
  await admin.query(await readFile(new URL("../../../supabase/migrations/20261123074025_native_reminder_authority.sql", import.meta.url),"utf8"));
}

/** Own synthetic principal, not a login bypass or a credential copied from another test. */
export async function withReminderHttpFixture(run: (token: string, scope: {
  userId: string; deviceId: string; collectorVersion: number; consentVersion: number;
}, revoke: () => Promise<void>, device: {
  bindSelector(digest: string): Promise<void>; replaceCollector(): Promise<void>;
}) => Promise<void>) {
  if (process.env.TEST_DATABASE_URL !== "postgresql://postgres:postgres@127.0.0.1:5432/account_book_test" ||
    process.env.TEST_DATABASE_DISPOSABLE !== "true") throw new Error("DISPOSABLE_ONLY");
  const db = new Client({connectionString:CORE_URL});
  await db.connect();
  try {
    const userId = await seedUser(db), sid = await seedCollectorSession(db,userId);
    const selector = randomBytes(32).toString("base64url");
    const hash = createHash("sha256").update(selector).digest();
    await withCollectorClient(userId, async c => {await changeCollector(c,sid,0); await changeConsent(c,sid,0);});
    const row = (await db.query(`update app_private.auth_sessions set selector_hash=$2,created_at=now()-interval '4 days',
      last_seen_at=now()-interval '3 days',access_token_expires_at=now()-interval '2 days'
      where id=$1 returning device_id,supabase_session_id`,[sid,hash])).rows[0];
    await db.query("insert into auth.sessions(id,user_id) values($1,$2)",[row.supabase_session_id,userId]);
    await run(selector,{userId,deviceId:row.device_id,collectorVersion:1,consentVersion:1}, async () => {
      await db.query("delete from auth.sessions where id=$1",[row.supabase_session_id]);
    }, {
      async bindSelector(digest) {
        if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid synthetic selector digest");
        const result=await db.query("update app_private.auth_sessions set selector_hash=$1 where user_id=$2 and id=$3",
          [Buffer.from(digest,"hex"),userId,sid]);
        if(result.rowCount !== 1) throw new Error("Missing synthetic session");
      },
      async replaceCollector() {
        const replacement=await seedCollectorSession(db,userId);
        await withCollectorClient(userId,c=>changeCollector(c,replacement,1,"activate",true));
      },
    });
  } finally {await db.end();}
}
