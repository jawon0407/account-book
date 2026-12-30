import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  NotificationReceiptSchema,
  SyntheticNotificationIngestionInputSchema,
  TransactionListResponseSchema,
} from "@account-book/contracts";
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
let postgresServerIsLoopback: boolean;
const token = Buffer.alloc(32, 73).toString("base64url"),
  origin = "https://app.example.test";

beforeAll(async () => {
  db = await openNotificationConsentDatabase(true);
  // Published container ports can connect via host loopback while PostgreSQL receives a bridge connection.
  const { rows: [server] } = await db.admin.query<{ loopback: boolean }>(
    "select coalesce(inet_server_addr()='127.0.0.1'::inet,false) as loopback",
  );
  if (!server) throw new Error("Missing disposable PostgreSQL server address check");
  postgresServerIsLoopback = server.loopback;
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

function postSyntheticFee(eventId: string, amountKrw: number, feeKrw?: number) {
  return controller.handle("notificationsCreate", new Request(`${origin}/api/native/notification-transactions`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      eventId, amountKrw, feeKrw, collectorVersion: 1, consentVersion: 1,
      sourceApp: "com.android.shell", parserVersion: "financial-message-v1",
      type: "income", counterpartyName: "Synthetic Fee Counterparty", receivedAt: "2026-11-02T01:00:00.000Z",
    }),
  }));
}

it("stores a linked separate expense once without changing the main amount or exposing the fee reference", async ({ skip }) => {
  if (!postgresServerIsLoopback) return skip("Requires PostgreSQL itself to be bound on IPv4 loopback");
  const id = randomUUID();
  const first = await postSyntheticFee(id, 19_800, 370);
  expect(first.status).toBe(201);
  const publicReceipt = NotificationReceiptSchema.parse(await first.json());
  const { rows } = await db.admin.query(
    `select a.id, a.amount_krw::int as amount, a.kind, b.amount_krw::int as fee, b.kind as fee_kind,
       b.counterparty_name as fee_party, b.memo as fee_memo, a.occurred_at=b.occurred_at as same_time
      from finance.notification_receipts r
      join finance.transaction_history a on a.user_id=r.user_id and a.id=r.transaction_id
      join finance.transaction_history b on b.user_id=r.user_id and b.id=r.fee_transaction_id
      where r.user_id=$1 and r.event_id=$2`,
    [user, id],
  );
  expect(rows).toEqual([{
    id: publicReceipt.transactionId, amount: 19_800, kind: "income", fee: 370, fee_kind: "expense",
    fee_party: null, fee_memo: "수수료", same_time: true,
  }]);
  const same = await postSyntheticFee(id, 19_800, 370);
  expect(same.status).toBe(201);
  expect(await same.json()).toEqual(publicReceipt);
  expect((await postSyntheticFee(id, 19_800, 371)).status).toBe(409);
  expect((await db.admin.query(
    "select kind, amount_krw::int as amount from finance.transaction_history where user_id=$1 and amount_krw in (19800,370,371) order by amount desc",
    [user],
  )).rows).toEqual([{ kind: "income", amount: 19_800 }, { kind: "expense", amount: 370 }]);
});

it("rolls back the original and receipt when storage rejects the separate fee", async ({ skip }) => {
  if (!postgresServerIsLoopback) return skip("Requires PostgreSQL itself to be bound on IPv4 loopback");
  const id = randomUUID();
  await db.admin.query("alter table finance.transaction_history add constraint synthetic_fee_test_failure check (amount_krw <> 373)");
  try {
    expect((await postSyntheticFee(id, 19_801, 373)).status).toBe(503);
    const { rows } = await db.admin.query(
      `select
         (select count(*)::int from finance.notification_receipts where user_id=$1 and event_id=$2) as receipts,
         (select count(*)::int from finance.transaction_history where user_id=$1 and amount_krw in (19801,373)) as entries`,
      [user, id],
    );
    expect(rows).toEqual([{ receipts: 0, entries: 0 }]);
  } finally {
    await db.admin.query("alter table finance.transaction_history drop constraint synthetic_fee_test_failure");
  }
});

it.for([
  { condition: "missing marker", sql: "delete from app_private.synthetic_notification_fee_fixture", amount: 19_802 },
  { condition: "wrong marker", sql: "update app_private.synthetic_notification_fee_fixture set purpose='other-local-purpose'", amount: 19_803 },
])("denies a fee when the local DB has a $condition but accepts the ordinary synthetic receipt", async ({ sql, amount }, { skip }) => {
  if (!postgresServerIsLoopback) return skip("Requires PostgreSQL loopback to isolate the marker gate");
  const id = randomUUID();
  await db.admin.query(sql);
  try {
    expect((await postSyntheticFee(id, amount, 374)).status).toBe(503);
    const { rows } = await db.admin.query(
      `select
         (select count(*)::int from finance.notification_receipts where user_id=$1 and event_id=$2) as receipts,
         (select count(*)::int from finance.transaction_history where user_id=$1 and amount_krw in ($3,374)) as entries`,
      [user, id, amount],
    );
    expect(rows).toEqual([{ receipts: 0, entries: 0 }]);
    expect((await postSyntheticFee(id, amount)).status).toBe(201);
  } finally {
    await db.admin.query(`insert into app_private.synthetic_notification_fee_fixture
      values (true,current_database(),'notification-fee-disposable-v1')
      on conflict (singleton) do update set database_name=excluded.database_name,purpose=excluded.purpose`);
  }
});

it("denies a fee over a non-loopback PostgreSQL connection despite a correct fixture marker", async ({ skip }) => {
  if (postgresServerIsLoopback) return skip("Covers a published container port, not a direct local PostgreSQL socket");
  const { rows: marker } = await db.admin.query(
    "select 1 from app_private.synthetic_notification_fee_fixture where singleton and database_name=current_database() and purpose='notification-fee-disposable-v1'",
  );
  expect(marker).toHaveLength(1);
  const id = randomUUID(), amount = 19_804, fee = 375;
  expect((await postSyntheticFee(id, amount, fee)).status).toBe(503);
  const { rows } = await db.admin.query(
    `select
       (select count(*)::int from finance.notification_receipts where user_id=$1 and event_id=$2) as receipts,
       (select count(*)::int from finance.transaction_history where user_id=$1 and amount_krw in ($3,$4)) as entries`,
    [user, id, amount, fee],
  );
  expect(rows).toEqual([{ receipts: 0, entries: 0 }]);
  expect((await postSyntheticFee(id, amount)).status).toBe(201);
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

it.skipIf(process.env.RUN_QWEN_LEDGER_REPLAY !== "1")(
  "persists the Kotlin Qwen replay exactly once and refuses a conflicting or invalid request",
  async () => {
    // The Kotlin host verifier produces this body through the actual Android HTTPS serializer.
    // An explicit run must fail if no artifact was provided; never substitute a hand-built event.
    const serialized = await readFile(
      new URL(
        "../../apps/mobile/dist/native-tests/qwen-ledger-event.json",
        import.meta.url,
      ),
      "utf8",
    );
    const event = SyntheticNotificationIngestionInputSchema.parse(
      JSON.parse(serialized),
    );
    const expected = {
      sourceApp: "com.android.shell",
      parserVersion: "financial-message-v1",
      type: "expense",
      amountKrw: 2_340,
      counterpartyName: "모의하늘상점",
    };
    expect(event).toMatchObject(expected);
    expect(event.paymentInstrument).toBeUndefined();

    async function counts() {
      const {
        rows: [count],
      } = await db.admin.query<{
        receipts: number;
        entries: number;
      }>(
        `select (select count(*)::int from finance.notification_receipts where user_id=$1) as receipts,
          (select count(*)::int from finance.transaction_history where user_id=$1) as entries`,
        [user],
      );
      if (!count) throw new Error("Missing disposable database count");
      return count;
    }
    function send(body: string) {
      return controller.handle(
        "notificationsCreate",
        new Request(`${origin}/api/native/notification-transactions`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body,
        }),
      );
    }

    const before = await counts();
    const previous = await db.admin.query(
      "select 1 from finance.notification_receipts where user_id=$1 and event_id=$2",
      [user, event.eventId],
    );
    expect(previous.rows).toEqual([]);
    const first = await send(serialized);
    expect(first.status).toBe(201);
    const receipt = NotificationReceiptSchema.parse(await first.json());
    expect(receipt.eventId).toBe(event.eventId);
    // Legacy stored responses omit status; the Android HTTPS transport defaults it to stored.
    expect(receipt.status ?? "stored").toBe("stored");
    expect(receipt.transactionId).not.toBeNull();
    const afterFirst = {
      receipts: before.receipts + 1,
      entries: before.entries + 1,
    };
    expect(await counts()).toEqual(afterFirst);
    const stored = await db.admin.query(
      "select status, transaction_id from finance.notification_receipts where user_id=$1 and event_id=$2",
      [user, event.eventId],
    );
    expect(stored.rows).toEqual([
      { status: "stored", transaction_id: receipt.transactionId },
    ]);

    const replay = await send(serialized);
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual(receipt);
    expect(await counts()).toEqual(afterFirst);

    const conflict = await send(JSON.stringify({ ...event, amountKrw: 2_341 }));
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({
      code: "LEDGER_IDEMPOTENCY_CONFLICT",
    });
    const invalid = await send(
      JSON.stringify({
        ...event,
        eventId: randomUUID(),
        rawText: "synthetic-only invalid field",
      }),
    );
    expect(invalid.status).toBe(400);
    expect(await counts()).toEqual(afterFirst);

    const list = await controller.handle(
      "transactionsList",
      new Request(`${origin}/api/native/transactions`, {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    expect(list.status).toBe(200);
    const { items } = TransactionListResponseSchema.parse(await list.json());
    expect(items.filter(({ id }) => id === receipt.transactionId)).toEqual([
      expect.objectContaining({
        id: receipt.transactionId,
        kind: expected.type,
        amountKrw: expected.amountKrw,
        counterpartyName: expected.counterpartyName,
      }),
    ]);
  },
);
