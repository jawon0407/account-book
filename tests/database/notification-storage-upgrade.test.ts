import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, expect, it } from "vitest";
import { seedUser } from "./support/core-fixtures.js";
import {
  seedCollectorSession,
  changeCollector,
} from "./support/collector-fixtures.js";
import {
  openNotificationConsentDatabase,
  withConsentClient,
  collectionAllowed,
} from "./support/notification-consent-fixtures.js";

let db: Awaited<ReturnType<typeof openNotificationConsentDatabase>>;
beforeAll(async () => {
  db = await openNotificationConsentDatabase(true, false);
});
afterAll(async () => {
  await db?.close();
});
it("requires explicit reconsent after upgrading and preserves withdrawal without a notice", async () => {
  const user = await seedUser(db.admin),
    sid = await seedCollectorSession(db.admin, user);
  await withConsentClient(user, async (c) => {
    await changeCollector(c, sid, 0);
    await c.query(
      "select * from app_private.notification_consent_change($1,0,'accept','notification-access-v1')",
      [sid],
    );
  });
  await db.admin.query("set role app_consent_test_owner");
  try {
    await db.admin.query(
      await readFile(
        new URL(
          "../../supabase/migrations/20261102074640_notification_storage_consent.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
  } finally {
    await db.admin.query("reset role");
  }
  const status = () =>
    withConsentClient(
      user,
      async (c) =>
        (
          await c.query(
            "select * from app_private.notification_consent_status($1)",
            [sid],
          )
        ).rows[0],
    );
  expect(await status()).toEqual({
    version: 1,
    state: "outdated",
    noticeVersion: "notification-storage-v2",
  });
  expect(await withConsentClient(user, (c) => collectionAllowed(c, sid))).toBe(
    false,
  );
  await expect(
    withConsentClient(user, (c) =>
      c.query(
        "select * from app_private.notification_consent_change($1,1,'accept','notification-access-v1')",
        [sid],
      ),
    ),
  ).rejects.toMatchObject({ code: "22023" });
  await withConsentClient(user, (c) =>
    c.query(
      "select * from app_private.notification_consent_change($1,1,'accept','notification-storage-v2')",
      [sid],
    ),
  );
  expect(
    await withConsentClient(user, (c) => collectionAllowed(c, sid, 2)),
  ).toBe(true);
  await withConsentClient(user, (c) =>
    c.query(
      "select * from app_private.notification_consent_change($1,2,'withdraw',null)",
      [sid],
    ),
  );
  expect(
    await withConsentClient(user, (c) => collectionAllowed(c, sid, 2)),
  ).toBe(false);
  expect(await status()).toEqual({
    version: 3,
    state: "withdrawn",
    noticeVersion: "notification-storage-v2",
  });
  await withConsentClient(user,c=>c.query("select * from app_private.notification_consent_change($1,3,'accept','notification-storage-v2')",[sid]));
  await db.admin.query("set role app_consent_test_owner");
  try {await db.admin.query(await readFile(new URL("../../supabase/migrations/20261104000217_notification_mapping_consent.sql",import.meta.url),"utf8"));}
  finally {await db.admin.query("reset role");}
  expect(await status()).toMatchObject({state:"outdated",noticeVersion:"notification-storage-v3"});
  expect(await withConsentClient(user,c=>collectionAllowed(c,sid,4))).toBe(false);
  await expect(withConsentClient(user,c=>c.query("select * from app_private.notification_consent_change($1,4,'accept','notification-storage-v2')",[sid]))).rejects.toMatchObject({code:"22023"});
  await withConsentClient(user,c=>c.query("select * from app_private.notification_consent_change($1,4,'accept','notification-storage-v3')",[sid]));
  expect(await withConsentClient(user,c=>collectionAllowed(c,sid,5))).toBe(true);
  await db.admin.query("set role app_consent_test_owner");
  try {await db.admin.query(await readFile(new URL("../../supabase/migrations/20261104054904_notification_background_consent.sql",import.meta.url),"utf8"));}
  finally {await db.admin.query("reset role");}
  expect(await status()).toMatchObject({version:5,state:"outdated",noticeVersion:"notification-background-v4"});
  expect(await withConsentClient(user,c=>collectionAllowed(c,sid,5))).toBe(false);
  await expect(withConsentClient(user,c=>c.query("select * from app_private.notification_consent_change($1,5,'accept','notification-storage-v3')",[sid]))).rejects.toMatchObject({code:"22023"});
  await withConsentClient(user,c=>c.query("select * from app_private.notification_consent_change($1,5,'accept','notification-background-v4')",[sid]));
  expect(await withConsentClient(user,c=>collectionAllowed(c,sid,6))).toBe(true);
  await withConsentClient(user,c=>c.query("select * from app_private.notification_consent_change($1,6,'withdraw',null)",[sid]));
  expect(await withConsentClient(user,c=>collectionAllowed(c,sid,6))).toBe(false);
  expect(await status()).toMatchObject({version:7,state:"withdrawn"});
});
