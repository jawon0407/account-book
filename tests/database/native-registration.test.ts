import { randomBytes, randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CORE_URL, openCoreDatabase, type CoreDatabase } from "./support/core-database.js";
import { NativeRegistration } from "../../apps/web/src/server/native-auth/native-registration.js";
vi.mock("../../apps/web/node_modules/server-only/index.js", () => ({}));

let db: CoreDatabase, bff: Client, registration: NativeRegistration;
beforeAll(async () => {
  db = await openCoreDatabase();
  bff = new Client({ connectionString: CORE_URL }); await bff.connect();
  await bff.query("set session authorization app_session_bff");
  registration = new NativeRegistration((sql, values) => bff.query(sql, values), { currentKeyId:"qa",keys:new Map([["qa",randomBytes(32)]]) });
});
afterAll(async () => { await bff?.end(); await db?.close(); });
const insert = (email: string, ticket?: string) => db.admin.query(
  "insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values ($1,$2,'{\"provider\":\"email\"}',$3) returning id",
  [randomUUID(), email, JSON.stringify(ticket ? { account_book_registration:ticket } : {})]);

describe("verified signup identity", () => {
  it("binds a one-time ticket to one email, activates only on confirmation, never trusts later metadata, removes names on deletion", async () => {
    const email = "new@example.test";
    const ticket = await registration.stage(email, " 가상 이름 ", "별명");
    await expect(insert("not-this-user@example.test",ticket)).rejects.toMatchObject({code:"22023"});
    const {id} = (await insert(email,ticket)).rows[0];
    await expect(insert(email,ticket)).rejects.toMatchObject({code:"22023"});
    expect(await registration.permitsRecovery(email,"가상 이름")).toBe(false);
    const profile = () => db.admin.query('select nickname,native_signup_profile_eligible as eligible from "user".users where user_id=$1',[id]).then(v=>v.rows[0]);
    expect(await profile()).toMatchObject({nickname:null,eligible:false});
    await db.admin.query("update auth.users set email_confirmed_at=now(), raw_user_meta_data='{}' where id=$1",[id]);
    expect(await profile()).toMatchObject({nickname:"별명",eligible:true});
    expect(await registration.permitsRecovery("NEW@example.test","가상 이름")).toBe(true);
    for (const value of [undefined,"다른 이름","별명"]) expect(await registration.permitsRecovery(email,value)).toBe(false);
    await db.admin.query('update "user".users set deleted_at=now() where user_id=$1',[id]);
    expect(await registration.permitsRecovery(email,"가상 이름")).toBe(false);
    expect((await db.admin.query("select count(*)::int as count from app_private.native_registration where user_id=$1",[id])).rows[0].count).toBe(0);
  });
  it("retains email-only recovery only for verified legacy accounts and never for missing or expired-ticket accounts", async () => {
    expect(await registration.permitsRecovery("absent@example.test")).toBe(false);
    const email = "legacy@example.test", {id} = (await insert(email)).rows[0];
    expect(await registration.permitsRecovery(email)).toBe(false);
    await db.admin.query('update auth.users set email_confirmed_at=now() where id=$1',[id]);
    expect(await registration.permitsRecovery(email)).toBe(true);
    const ticket = await registration.stage("expired@example.test","가상 이름","별명");
    await db.admin.query("update app_private.native_registration set expires_at=now() where ticket=$1",[ticket]);
    await expect(insert("expired@example.test",ticket)).rejects.toMatchObject({code:"22023"});
  });
  it("limits the raw identity table even from the BFF and exposes neither staging nor lookup to API / client roles", async () => {
    await expect(bff.query("select * from app_private.native_registration")).rejects.toMatchObject({code:"42501"});
    for (const role of ["app_api","anon","authenticated","service_role"])
      expect((await db.admin.query("select has_function_privilege($1,'app_private.native_recovery_identity(text)','execute') as lookup,has_function_privilege($1,'app_private.stage_native_registration(uuid,text,text,jsonb)','execute') as stage",[role])).rows[0]).toEqual({lookup:false,stage:false});
  });
  it("does not downgrade a damaged identity to legacy, and provider hard deletion removes the registry", async () => {
    const email="damaged@example.test", ticket=await registration.stage(email,"테스트","테스트");
    const {id}=(await insert(email,ticket)).rows[0];
    await db.admin.query("update auth.users set email_confirmed_at=now() where id=$1",[id]);
    await db.admin.query("update app_private.native_registration set sealed_name='{}' where user_id=$1",[id]);
    expect(await registration.permitsRecovery(email,"테스트")).toBe(false);
    await db.admin.query("delete from auth.users where id=$1",[id]);
    expect((await db.admin.query("select count(*)::int as n from app_private.native_registration where user_id=$1",[id])).rows[0].n).toBe(0);
  });
});
