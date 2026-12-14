import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { notificationHttpFixture } from "../../apps/api/test-fixtures/notification-http.js";
import { CoreController } from "../../apps/web/src/server/core/core-controller.js";
import { NativeClient } from "../../apps/mobile/src/api/native-client.js";
import { NotificationDelivery } from "../../apps/mobile/src/collector/notification-delivery.js";
import { NotificationUploader } from "../../apps/mobile/src/collector/notification-uploader.js";
import { seedUser } from "./support/core-fixtures.js";
import {
  changeCollector,
  seedCollectorSession,
} from "./support/collector-fixtures.js";
import {
  CONSENT_URL,
  changeConsent,
  openNotificationConsentDatabase,
  withConsentClient,
} from "./support/notification-consent-fixtures.js";

// Value: protects=mobile->BFF->signed Nest->RLS commit and lost response; seam=existing transport injection.
// No claim: OS notification delivery, TLS sockets and real Supabase login (synthetic session resolver).
let db: Awaited<ReturnType<typeof openNotificationConsentDatabase>>, pool: Pool;
let http: Awaited<ReturnType<typeof notificationHttpFixture>>,
  controller: CoreController;
let user: string,
  sid: string,
  roleCreated = false;
const token = Buffer.alloc(32, 73).toString("base64url"),
  origin = "https://app.example.test";

beforeAll(async () => {
  db = await openNotificationConsentDatabase(true);
  user = await seedUser(db.admin);
  sid = await seedCollectorSession(db.admin, user);
  await withConsentClient(user, async (c) => {
    await changeConsent(c, sid, 0);
    await changeCollector(c, sid, 0);
    await c.query(
      "insert into \"user\".ledger_time_history(user_id,time_zone) values($1,'Asia/Seoul')",
      [user],
    );
  });
  const password = randomBytes(24).toString("hex");
  await db.admin.query(
    `create role notification_chain_runner login password '${password}' in role app_api`,
  );
  roleCreated = true;
  const url = new URL(CONSENT_URL);
  url.username = "notification_chain_runner";
  url.password = password;
  pool = new Pool({ connectionString: url.href, max: 2 });
  http = await notificationHttpFixture(pool, user);
  controller = new CoreController(
    {
      configuredOrigin: new URL(origin),
      csrfKey: new Uint8Array(32),
      now: () => new Date(),
      delegatedApiClient: http.client,
      sessions: {
        resolve: async () => ({
          userId: user,
          sessionId: sid,
          deviceId: sid,
          clientChannel: "android",
          accessToken: "synthetic-access",
          refreshToken: "synthetic-refresh",
          supabaseSessionId: sid,
          rotationVersion: 0,
          accessTokenExpiresAt: new Date(Date.now() + 120000),
        }),
      },
    },
    { channel: "android", limiter: { consume: async () => true } },
  );
});
afterAll(async () => {
  await http?.close();
  await pool?.end();
  if (db) {
    if (roleCreated)
      await db.admin.query("drop role notification_chain_runner");
    await db.close();
  }
});

it.each([
  { lost: false, counterpartyName: "Synthetic Shop" },
  { lost: true, counterpartyName: "Synthetic Shop" },
  { lost: false, counterpartyName: null },
])(
  "stores one synthetic transaction across all layers (lost POST=$lost, party=$counterpartyName)",
  async ({ lost, counterpartyName }) => {
    let posts = 0,
      gets = 0;
    const mobile = new NativeClient(origin, async (input, init) => {
      const req = new Request(input, init),
        id = new URL(req.url).pathname.split("/").at(-1)!;
      if (req.method === "POST") posts++;
      else gets++;
      const response = await controller.handle(
        req.method === "POST" ? "notificationsCreate" : "notificationsGet",
        req,
        req.method === "GET" ? { id } : {},
      );
      expect(response.status).toBe(req.method === "POST" ? 201 : 200);
      if (lost && req.method === "POST")
        throw new TypeError("synthetic response loss after commit");
      return response;
    });
    const eventId = randomUUID();
    const native = {
      pending: async () => [
        {
          eventId,
          sourceApp: "com.android.shell",
          parserVersion: "kb-v1",
          direction: "expense",
          amount: 2000,
          counterpartyName,
          localTime: "11/02 10:00",
          receivedAt: 1793581200000,
          timeNeedsReview: true,
        },
      ],
      acknowledge: vi.fn(async () => true),
    };
    const uploader = new NotificationUploader({
      createNotification: (input) => mobile.notifications.create(token, input),
      notificationReceipt: (id) => mobile.notifications.get(token, id),
    });
    expect(
      await uploader.sendOne(
        new NotificationDelivery(native, 1, () => true),
        { consentVersion: 1, collectorVersion: 1 },
        () => true,
      ),
    ).toBe("saved");
    expect(posts).toBe(1);
    expect(gets).toBe(lost ? 1 : 0);
    expect(native.acknowledge).toHaveBeenCalledWith(1, eventId);
    const rows = await db.admin.query(
      `select n.source_app,n.time_needs_review,t.amount_krw,t.account_id,t.category_id,t.counterparty_name
    from finance.notification_receipts n join finance.transaction_history t on t.id=n.transaction_id and t.user_id=n.user_id where n.user_id=$1 and n.event_id=$2`,
      [user, eventId],
    );
    expect(rows.rows).toEqual([
      {
        source_app: "com.android.shell",
        time_needs_review: true,
        amount_krw: "2000",
        account_id: null,
        category_id: null,
        counterparty_name: counterpartyName,
      },
    ]);
  },
);

it("preserves setup guidance through mobile/BFF/Nest and stores only a new event after explicit setup", async () => {
  // Regression: actual RLS-backed API409 was converted to BFF502 for a new account.
  await db.admin.query(
    'delete from "user".ledger_time_history where user_id=$1',
    [user],
  );
  let posts = 0,
    gets = 0;
  const statuses: number[] = [];
  const mobile = new NativeClient(origin, async (input, init) => {
    const request = new Request(input, init);
    if (request.method === "POST") posts++;
    else gets++;
    const response = await controller.handle(
      request.method === "POST" ? "notificationsCreate" : "notificationsGet",
      request,
      request.method === "GET"
        ? { id: new URL(request.url).pathname.split("/").at(-1)! }
        : {},
    );
    statuses.push(response.status);
    return response;
  });
  const uploader = new NotificationUploader({
    createNotification: (input) => mobile.notifications.create(token, input),
    notificationReceipt: (id) => mobile.notifications.get(token, id),
  });
  const rejectedId = randomUUID(),
    nextId = randomUUID();
  const send = (eventId: string) =>
    uploader.sendOne(
      new NotificationDelivery(
        {
          pending: async () => [
            {
              eventId,
              sourceApp: "com.android.shell",
              parserVersion: "kb-v1",
              direction: "expense",
              amount: 2000,
              counterpartyName: "Synthetic Shop",
              localTime: "11/03 10:00",
              receivedAt: Date.now(),
              timeNeedsReview: true,
            },
          ],
          acknowledge: async () => true,
        },
        1,
        () => true,
      ),
      { collectorVersion: 1, consentVersion: 1 },
      () => true,
    );
  try {
    expect(await send(rejectedId)).toBe("time-setup-required");
    expect(statuses).toEqual([409]);
    expect(posts).toBe(1);
    expect(gets).toBe(0);
    expect(
      (
        await db.admin.query(
          "select count(*)::int n from finance.notification_receipts where user_id=$1 and event_id=$2",
          [user, rejectedId],
        )
      ).rows[0].n,
    ).toBe(0);
    await withConsentClient(user, (c) =>
      c.query(
        "insert into \"user\".ledger_time_history(user_id,time_zone) values($1,'Asia/Seoul')",
        [user],
      ),
    );
    expect(await send(nextId)).toBe("saved");
    expect(statuses).toEqual([409, 201]);
    expect(posts).toBe(2);
    expect(gets).toBe(0);
    expect(
      (
        await db.admin.query(
          "select count(*)::int n from finance.notification_receipts where user_id=$1 and event_id in ($2,$3)",
          [user, rejectedId, nextId],
        )
      ).rows[0].n,
    ).toBe(1);
  } finally {
    // Restore only this owned fixture so an assertion failure does not pollute sibling tests.
    await db.admin.query(
      'insert into "user".ledger_time_history(user_id,time_zone) select $1,\'Asia/Seoul\' where not exists(select 1 from "user".ledger_time_history where user_id=$1)',
      [user],
    );
  }
});
