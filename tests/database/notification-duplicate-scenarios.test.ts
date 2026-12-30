import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  NotificationIngestionInputSchema,
  NotificationReceiptSchema,
  type NotificationIngestionInput,
} from "@account-book/contracts";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { notificationHttpFixture } from "../../apps/api/test-fixtures/notification-http.js";
import { UserDatabase } from "../../apps/api/src/core/user-database.js";
import { NotificationTransactionsRepository } from "../../apps/api/src/notification-transactions/notification-transactions.repository.js";
import { NotificationReviewsRepository } from "../../apps/api/src/notification-transactions/notification-reviews.repository.js";
import { LedgerSummaryRepository } from "../../apps/api/src/transactions/ledger-summary.repository.js";
import { TransactionsRepository } from "../../apps/api/src/transactions/transactions.repository.js";
import { SourceMappingsRepository } from "../../apps/api/src/source-mappings/source-mappings.repository.js";
import { LedgerRelationsRepository } from "../../apps/api/src/ledger-relations/ledger-relations.repository.js";
import {
  changeCollector,
  seedCollectorSession,
} from "./support/collector-fixtures.js";
import { seedAccount, seedUser } from "./support/core-fixtures.js";
import {
  changeConsent,
  CONSENT_URL,
  openNotificationConsentDatabase,
  withConsentClient,
} from "./support/notification-consent-fixtures.js";

let db: Awaited<ReturnType<typeof openNotificationConsentDatabase>>, pool: Pool;
let http: Awaited<ReturnType<typeof notificationHttpFixture>>;
let roleCreated = false;
const role = "notification_duplicate_qa";
const postedAt = Date.parse("2026-11-02T01:00:00.000Z");

beforeAll(async () => {
  db = await openNotificationConsentDatabase(true);
  const password = randomBytes(24).toString("hex");
  await db.admin.query(
    `create role ${role} login password '${password}' in role app_api`,
  );
  roleCreated = true;
  const url = new URL(CONSENT_URL);
  url.username = role;
  url.password = password;
  pool = new Pool({ connectionString: url.href, max: 4 });
  // In-process HTTP fixture only, with an isolated RLS database; never arm the real-alert pilot.
  http = await notificationHttpFixture(
    pool,
    randomUUID(),
    new NotificationTransactionsRepository(new UserDatabase(pool), true),
  );
});

afterAll(async () => {
  try {
    await http?.close();
    await pool?.end();
    if (roleCreated) await db.admin.query(`drop role ${role}`);
  } finally {
    await db?.close();
  }
});

async function snapshot(user: string) {
  const {
    rows: [ledger],
  } = await db.admin.query<{ count: number; amount: number }>(
    `select count(*)::int count, coalesce(sum(amount_krw),0)::int amount
      from finance.transaction_history where user_id=$1 and deleted_at is null`,
    [user],
  );
  const { rows: receipts } = await db.admin.query<{ status: string }>(
    `select status from finance.notification_receipts where user_id=$1 order by status`,
    [user],
  );
  const { rows: candidates } = await db.admin.query<{ state: string }>(
    `select state from finance.notification_review_candidates where user_id=$1 order by state`,
    [user],
  );
  return {
    ...ledger,
    receipts: receipts.map((r) => r.status),
    candidates: candidates.map((c) => c.state),
  };
}

async function setupEmptyLedger() {
  const user = await seedUser(db.admin);
  const sid = await seedCollectorSession(db.admin, user);
  await withConsentClient(user, async (client) => {
    await changeConsent(client, sid, 0);
    await changeCollector(client, sid, 0);
    await client.query(
      'insert into "user".ledger_time_history(user_id,time_zone) values($1,$2)',
      [user, "Asia/Seoul"],
    );
  });
  const before = await snapshot(user);
  expect(before).toEqual({ count: 0, amount: 0, receipts: [], candidates: [] });
  const request = (body: NotificationIngestionInput) => http.client.request({
    method: "POST",
    scope: "notification:write",
    target: "/v1/notification-transactions",
    contentType: "application/json",
    clientChannel: "android",
    userId: user,
    sessionId: sid,
    body: Buffer.from(JSON.stringify(body)),
  });
  return {
    user,
    before,
    request,
    send: async (body: NotificationIngestionInput) => {
      const response = await request(body);
      expect(response.status).toBe(201);
      return NotificationReceiptSchema.parse(await response.json());
    },
  };
}

const cases = [
  {
    name: "same ID replay",
    change: {},
    statuses: ["stored"],
    candidates: [],
    count: 1,
    same: true,
  },
  {
    name: "new ID and same bank, identical evidence",
    change: { newId: true },
    statuses: ["stored", "stored"],
    candidates: [],
    count: 2,
    same: false,
  },
  {
    name: "new ID and matching KB/Toss",
    change: { newId: true, toss: true, delayMs: 1_000 },
    statuses: ["linked", "stored"],
    candidates: ["same"],
    count: 1,
    same: true,
  },
  {
    name: "same amount, separate transaction times",
    change: { newId: true, toss: true, delayMs: 60_000, newTime: true },
    statuses: ["stored", "stored"],
    candidates: [],
    count: 2,
    same: false,
  },
  {
    name: "new ID and uncertain KB/Toss",
    change: { newId: true, toss: true, delayMs: 30_000 },
    statuses: ["review", "stored"],
    candidates: ["pending"],
    count: 1,
    same: false,
  },
];

it.each(cases)(
  "$name",
  async ({ name, change, statuses, candidates, count, same }) => {
    const { user, before, send } = await setupEmptyLedger();
    const amount = 5_000,
      delay = change.delayMs ?? 0;
    const first: NotificationIngestionInput = {
      eventId: randomUUID(),
      collectorVersion: 1,
      consentVersion: 1,
      sourceApp: "com.kbstar.kbbank",
      parserVersion: "kb-v1",
      type: "expense",
      paymentInstrument: "kb-check-card",
      amountKrw: amount,
      counterpartyName: "Synthetic Party",
      receivedAt: new Date(postedAt).toISOString(),
      accountSuffix: "0031",
      arrival: { runId: randomUUID(), elapsedMs: 10_000 },
      transactionTime: {
        occurredAt: new Date(postedAt).toISOString(),
        precision: "minute",
        sourceTimeZone: "Asia/Seoul",
      },
    };
    const a = await send(first);
    const b = await send({
      ...first,
      ...(change.newId ? { eventId: randomUUID() } : {}),
      ...(change.toss
        ? { sourceApp: "viva.republica.toss", parserVersion: "toss-v1" }
        : {}),
      receivedAt: new Date(postedAt + delay).toISOString(),
      arrival: { runId: first.arrival!.runId, elapsedMs: 10_000 + delay },
      ...(change.newTime
        ? {
            transactionTime: {
              ...first.transactionTime!,
              occurredAt: new Date(postedAt + delay).toISOString(),
            },
          }
        : {}),
    });
    expect(a.transactionId).not.toBeNull();
    expect(a.eventId === b.eventId).toBe(!change.newId);
    expect(a.transactionId === b.transactionId).toBe(same);
    expect(b.status ?? "stored").toBe(
      statuses.includes("review")
        ? "review"
        : statuses.includes("linked")
          ? "linked"
          : "stored",
    );
    if (!change.newId) expect(b).toEqual(a);
    const after = await snapshot(user);
    expect(after).toEqual({
      count,
      amount: count * amount,
      receipts: statuses,
      candidates,
    });
    console.info(
      JSON.stringify({
        name,
        before,
        after,
        sameTransactionId: same,
        bothHttp: 201,
      }),
    );
  },
);

const tossReplayCases = [
  {
    name: "KB forwarded card",
    id: "forwardedCard",
    instrument: "kb-check-card",
    second: "linked",
    count: 1,
  },
  {
    name: "KB forwarded card, variant",
    id: "forwardedCardSpaces",
    instrument: "kb-check-card",
    second: "linked",
    count: 1,
  },
  {
    name: "KB forwarded, cash title",
    id: "forwardedCashTitle",
    instrument: "kb-check-card",
    second: "linked",
    count: 1,
  },
  {
    name: "Toss direct, exact quoted body",
    id: "directQuoted",
    instrument: "toss-bank",
    second: "stored",
    count: 2,
  },
  {
    name: "Toss direct, supported cash body",
    id: "directSupported",
    instrument: "toss-bank",
    second: "stored",
    count: 2,
  },
  {
    name: "unknown method, card title",
    id: "unknownCard",
    instrument: "unknown",
    second: "review",
    count: 1,
  },
  {
    name: "unknown method, cash title",
    id: "unknownCash",
    instrument: "unknown",
    second: "review",
    count: 1,
  },
  {
    name: "different payment instrument despite matching account hint",
    id: "directSupported",
    instrument: "toss-bank",
    suffix: "321",
    second: "stored",
    count: 2,
  },
  {
    name: "same instrument with conflicting account hint",
    id: "forwardedCard",
    instrument: "kb-check-card",
    suffix: "654",
    second: "stored",
    count: 2,
  },
  {
    name: "known instrument with slow delivery",
    id: "forwardedCard",
    instrument: "kb-check-card",
    delay: 30_000,
    second: "review",
    count: 1,
  },
];

it("holds a legacy Toss receipt with no payment instrument despite close timing", async () => {
  const { user, send } = await setupEmptyLedger();
  const runId = randomUUID();
  const receipt: NotificationIngestionInput = {
    eventId: randomUUID(),
    sourceApp: "com.kbstar.kbbank",
    parserVersion: "kb-v1",
    type: "expense",
    amountKrw: 19_800,
    counterpartyName: "한일마트",
    collectorVersion: 1,
    consentVersion: 1,
    receivedAt: new Date(postedAt).toISOString(),
    arrival: { runId, elapsedMs: 10_000 },
  };
  const original = await send(receipt);
  expect(await send(receipt)).toEqual(original);
  const second = await send({
    ...receipt,
    eventId: randomUUID(),
    sourceApp: "viva.republica.toss",
    parserVersion: "toss-v1",
    receivedAt: new Date(postedAt + 1_000).toISOString(),
    arrival: { runId, elapsedMs: 11_000 },
  });
  expect(second).toMatchObject({ status: "review", transactionId: null });
  expect(await snapshot(user)).toEqual({
    count: 1,
    amount: 19_800,
    receipts: ["review", "stored"],
    candidates: ["pending"],
  });
});

it("holds an unknown instrument before another alert arrives and exposes it for manual review", async () => {
  const { user, send } = await setupEmptyLedger();
  const unknown: NotificationIngestionInput = {
    eventId: randomUUID(),
    sourceApp: "viva.republica.toss",
    parserVersion: "toss-v1",
    paymentInstrument: "unknown",
    type: "expense",
    amountKrw: 19_800,
    counterpartyName: "한일마트",
    collectorVersion: 1,
    consentVersion: 1,
    receivedAt: new Date(postedAt).toISOString(),
  };
  const receipt = await send(unknown);
  expect(receipt).toMatchObject({ status: "review", transactionId: null });
  expect(await send(unknown)).toEqual(receipt);
  expect(await snapshot(user)).toEqual({
    count: 0,
    amount: 0,
    receipts: ["review"],
    candidates: ["pending"],
  });
  const reviews = new NotificationReviewsRepository(new UserDatabase(pool));
  expect((await reviews.list(user)).items).toMatchObject([
    { state: "pending", possible: [], proposed: { amountKrw: 19_800 } },
  ]);
});

it.each([
  { wall: 5_000, elapsed: 4_000, linked: true },
  { wall: 5_001, elapsed: 5_000, linked: false },
  { wall: 5_000, elapsed: 5_001, linked: false },
  { wall: 5_000, elapsed: 3_999, linked: false },
])(
  "known KB instrument, delivered in reverse source order: wall=$wall elapsed=$elapsed",
  async ({ wall, elapsed, linked }) => {
    const { user, send } = await setupEmptyLedger();
    const runId = randomUUID();
    const first: NotificationIngestionInput = {
      eventId: randomUUID(),
      sourceApp: "viva.republica.toss",
      parserVersion: "toss-v1",
      paymentInstrument: "kb-check-card",
      type: "expense",
      amountKrw: 19_800,
      counterpartyName: "한일마트",
      collectorVersion: 1,
      consentVersion: 1,
      receivedAt: new Date(postedAt).toISOString(),
      arrival: { runId, elapsedMs: 10_000 },
    };
    const original = await send(first);
    const second = await send({
      ...first,
      eventId: randomUUID(),
      sourceApp: "com.kbstar.kbbank",
      parserVersion: "kb-v1",
      receivedAt: new Date(postedAt + wall).toISOString(),
      arrival: { runId, elapsedMs: 10_000 + elapsed },
    });
    expect(second).toMatchObject(
      linked
        ? { status: "linked", transactionId: original.transactionId }
        : { status: "review", transactionId: null },
    );
    expect(await snapshot(user)).toEqual({
      count: 1,
      amount: 19_800,
      receipts: [linked ? "linked" : "review", "stored"],
      candidates: [linked ? "same" : "pending"],
    });
  },
);

// Two device timestamps straddle midnight in the owner's ledger, not the server's time zone.
const octoberReceipt = "2026-10-31T14:59:59.500Z";
const kbEvidence = {
  occurredAt: "2026-10-31T14:58:00.000Z",
  precision: "minute",
  sourceTimeZone: "Asia/Seoul",
} as const;
function kbTossPair(delayMs: number, bodyTime = false) {
  const runId = randomUUID();
  const kb: NotificationIngestionInput = {
    eventId: randomUUID(),
    collectorVersion: 1,
    consentVersion: 1,
    sourceApp: "com.kbstar.kbbank",
    parserVersion: "kb-v1",
    type: "expense",
    paymentInstrument: "kb-check-card",
    amountKrw: 5_000,
    counterpartyName: "모의상점",
    receivedAt: octoberReceipt,
    arrival: { runId, elapsedMs: 10_000 },
    ...(bodyTime ? { transactionTime: kbEvidence } : {}),
  };
  const toss: NotificationIngestionInput = {
    ...kb,
    eventId: randomUUID(),
    sourceApp: "viva.republica.toss",
    parserVersion: "toss-v1",
    transactionTime: undefined,
    receivedAt: new Date(Date.parse(octoberReceipt) + delayMs).toISOString(),
    arrival: { runId, elapsedMs: 10_000 + delayMs },
  };
  return { kb, toss };
}

it.each([
  { tossFirst: false, bodyTime: false },
  { tossFirst: true, bodyTime: false },
  { tossFirst: false, bodyTime: true },
  { tossFirst: true, bodyTime: true },
])("KB/Toss: preserves the October debit (Toss first=$tossFirst, body=$bodyTime)", async ({ tossFirst, bodyTime }) => {
  const { user, send } = await setupEmptyLedger();
  const { kb, toss } = kbTossPair(5_000, bodyTime);
  const [first, second] = tossFirst ? [toss, kb] : [kb, toss];
  const stored = await send(first);
  const linked = await send(second);
  expect(linked).toMatchObject({ status: "linked", transactionId: stored.transactionId });
  expect(await send(second)).toEqual(linked);
  expect(await snapshot(user)).toEqual({
    count: 1, amount: 5_000, receipts: ["linked", "stored"], candidates: ["same"],
  });
  const ledger = new TransactionsRepository(new UserDatabase(pool));
  const rows = await ledger.list(user, { from: "2026-10-31", to: "2026-11-01" });
  expect(rows.items).toMatchObject([{
    id: stored.transactionId,
    time: {
      occurredOn: "2026-10-31",
      occurredAt: bodyTime ? kbEvidence.occurredAt : octoberReceipt,
      precision: bodyTime ? "minute" : "millisecond",
      source: bodyTime ? "notification" : "device_received",
      sourceTimeZone: bodyTime ? "Asia/Seoul" : null,
      ledgerTimeZone: "Asia/Seoul",
    },
  }]);
});

it.each([
  { delay: 5_001, tossFirst: false, review: true },
  { delay: 5_001, tossFirst: true, review: true },
  { delay: 86_400_000, tossFirst: true, review: true },
  { delay: 86_400_001, tossFirst: true, review: false },
])("KB/Toss: review window without auto-link at $delay ms (Toss first=$tossFirst)", async ({ delay, tossFirst, review }) => {
  const { user, send } = await setupEmptyLedger();
  const { kb, toss } = kbTossPair(delay);
  await send(tossFirst ? toss : kb);
  const second = await send(tossFirst ? kb : toss);
  expect(second.status ?? "stored").toBe(review ? "review" : "stored");
  expect(await snapshot(user)).toEqual({
    count: review ? 1 : 2, amount: review ? 5_000 : 10_000,
    receipts: [review ? "review" : "stored", "stored"], candidates: review ? ["pending"] : [],
  });
});

it("KB/Toss: never overwrites a user-confirmed time on delayed delivery", async () => {
  const { user, send } = await setupEmptyLedger();
  const { kb, toss } = kbTossPair(1_000, true);
  const stored = await send(toss);
  const ledger = new TransactionsRepository(new UserDatabase(pool));
  const edited = await ledger.update(user, stored.transactionId!, {
    expectedVersion: 1, time: { ...kbEvidence, occurredAt: "2026-10-31T15:01:00.000Z" },
  });
  expect(edited.time).toMatchObject({ source: "user", occurredAt: "2026-10-31T15:01:00.000Z" });
  expect(await send(kb)).toMatchObject({ status: "review", transactionId: null });
  const rows = await ledger.list(user, { from: "2026-10-31", to: "2026-11-01" });
  expect(rows.items).toEqual([edited]);
});

async function mapBankAccount(user: string, accountId: string, source: "kb" | "toss" = "kb") {
  return new SourceMappingsRepository(new UserDatabase(pool)).save(user, {
    id: randomUUID(), expectedVersion: 0, enabled: true, accountId, accountSuffix: null,
    sourceApp: source === "kb" ? "com.kbstar.kbbank" : "viva.republica.toss",
    parserVersion: source === "kb" ? "kb-v1" : "toss-v1",
  });
}

it.each([false, true])("fills the missing account and corrects the month just once (original bank time=%s)", async (bodyTime) => {
  const { user, send } = await setupEmptyLedger();
  const accountId = await seedAccount(db.admin, user);
  await mapBankAccount(user, accountId);
  const { kb, toss } = kbTossPair(1_000, bodyTime);
  const first = await send(toss);
  const database = new UserDatabase(pool);
  const ledger = new TransactionsRepository(database);
  const range = { from: "2026-10-31", to: "2026-11-01" };
  expect((await ledger.list(user, range)).items).toMatchObject([{
    id: first.transactionId, accountId: null, accountResolution: "no_match", version: 1,
    time: { occurredOn: "2026-11-01" },
  }]);
  const late = await send(kb);
  expect(late).toMatchObject({ status: "linked", transactionId: first.transactionId });
  expect(await send(kb)).toEqual(late);
  expect(await send(toss)).toEqual(first);
  expect((await ledger.list(user, { ...range, accountId })).items).toMatchObject([{
    id: first.transactionId, accountId, accountResolution: "matched", version: 2,
    amountKrw: 5_000, time: { occurredOn: "2026-10-31", occurredAt: bodyTime ? kbEvidence.occurredAt : octoberReceipt },
  }]);
  expect((await ledger.list(user, { ...range, review: "unassigned_account" })).items).toEqual([]);
  expect(await snapshot(user)).toEqual({
    count: 1, amount: 5_000, receipts: ["linked", "stored"], candidates: ["same"],
  });
  const report = await new LedgerSummaryRepository(database).get(user, {
    from: "2026-10-31", to: "2026-10-31", groupBy: "account",
  });
  expect(report.buckets).toMatchObject([{ key: accountId, totals: { count: 1, expenseKrw: 5_000, incomeKrw: 0 } }]);
});

it.each(["missing mapping", "two mappings", "archived mapping", "another owner's mapping"] as const)(
  "does not guess a missing account when KB has %s", async (setup) => {
    const { user, send } = await setupEmptyLedger();
    if (setup === "another owner's mapping") {
      const other = await seedUser(db.admin);
      await mapBankAccount(other, await seedAccount(db.admin, other));
    } else if (setup === "archived mapping" || setup === "two mappings") {
      const accountId = await seedAccount(db.admin, user);
      await mapBankAccount(user, accountId);
      if (setup === "archived mapping")
        await db.admin.query("update finance.accounts set archived_at=clock_timestamp() where id=$1 and user_id=$2", [accountId, user]);
      else await mapBankAccount(user, await seedAccount(db.admin, user));
    }
    const { kb, toss } = kbTossPair(1_000);
    const first = await send(toss);
    expect(await send(kb)).toMatchObject({ status: "linked", transactionId: first.transactionId });
    const ledger = new TransactionsRepository(new UserDatabase(pool));
    expect((await ledger.list(user, { review: "unassigned_account" })).items).toMatchObject([{
      id: first.transactionId, accountId: null, accountResolution: "no_match",
    }]);
  },
);

it("keeps a Toss mapping from changing a bank-first receipt", async () => {
  const { user, send } = await setupEmptyLedger();
  await mapBankAccount(user, await seedAccount(db.admin, user), "toss");
  const { kb, toss } = kbTossPair(1_000);
  const first = await send(kb);
  expect(await send(toss)).toMatchObject({ status: "linked", transactionId: first.transactionId });
  const ledger = new TransactionsRepository(new UserDatabase(pool));
  expect((await ledger.list(user, { review: "unassigned_account" })).items).toMatchObject([{
    id: first.transactionId, accountId: null, accountResolution: "no_match", version: 1,
  }]);
});

it("leaves a manually assigned then cleared transaction unchanged when KB arrives", async () => {
  const { user, send } = await setupEmptyLedger();
  const accountId = await seedAccount(db.admin, user);
  await mapBankAccount(user, accountId);
  const { kb, toss } = kbTossPair(1_000, true);
  const first = await send(toss);
  const ledger = new TransactionsRepository(new UserDatabase(pool));
  const assigned = await ledger.update(user, first.transactionId!, { expectedVersion: 1, accountId });
  const cleared = await ledger.update(user, first.transactionId!, { expectedVersion: assigned.version, accountId: null });
  expect(await send(kb)).toMatchObject({ status: "review", transactionId: null });
  expect((await ledger.list(user, { review: "unassigned_account" })).items).toEqual([cleared]);
});

it("does not assign an account while the late KB receipt is only a review candidate", async () => {
  const { user, send } = await setupEmptyLedger();
  await mapBankAccount(user, await seedAccount(db.admin, user));
  const { kb, toss } = kbTossPair(5_001);
  const first = await send(toss);
  expect(await send(kb)).toMatchObject({ status: "review", transactionId: null });
  const ledger = new TransactionsRepository(new UserDatabase(pool));
  expect((await ledger.list(user, { review: "unassigned_account" })).items).toMatchObject([{
    id: first.transactionId, accountId: null, accountResolution: "no_match", version: 1,
  }]);
});

it("fills the KB account even when the existing time is already correct", async () => {
  const { user, send } = await setupEmptyLedger();
  const accountId = await seedAccount(db.admin, user);
  await mapBankAccount(user, accountId);
  const { kb, toss } = kbTossPair(0);
  const first = await send(toss);
  expect(await send(kb)).toMatchObject({ status: "linked", transactionId: first.transactionId });
  const ledger = new TransactionsRepository(new UserDatabase(pool));
  expect((await ledger.list(user, { accountId })).items).toMatchObject([{
    id: first.transactionId, accountId, accountResolution: "matched", version: 2,
    time: { occurredAt: octoberReceipt },
  }]);
});

it("rolls back an automatic link if the account-reason migration is not active", async () => {
  const { user, request, send } = await setupEmptyLedger();
  const accountId = await seedAccount(db.admin, user);
  await mapBankAccount(user, accountId);
  const { kb, toss } = kbTossPair(1_000);
  await send(toss);
  const ledger = new TransactionsRepository(new UserDatabase(pool));
  const prior = await ledger.list(user, {});
  await db.admin.query("alter table finance.transaction_history disable trigger resolve_linked_kb_notification_account");
  try {
    expect((await request(kb)).status).toBe(503);
    expect(await ledger.list(user, {})).toEqual(prior);
    expect(await snapshot(user)).toEqual({
      count: 1, amount: 5_000, receipts: ["stored"], candidates: [],
    });
  } finally {
    await db.admin.query("alter table finance.transaction_history enable trigger resolve_linked_kb_notification_account");
  }
});

it("links the late receipt without changing the account of a purchase member", async () => {
  const { user, send } = await setupEmptyLedger();
  await mapBankAccount(user, await seedAccount(db.admin, user));
  const { kb, toss } = kbTossPair(1_000);
  const first = await send(toss);
  const database = new UserDatabase(pool);
  const relations = new LedgerRelationsRepository(database);
  const group = await relations.createPurchase(user, {
    title: "모의 구매", transactions: [{ id: first.transactionId!, expectedVersion: 1 }],
    allocations: [], excessCompensationConfirmed: false,
  });
  expect(await send(kb)).toMatchObject({ status: "linked", transactionId: first.transactionId });
  expect((await new TransactionsRepository(database).list(user, { review: "unassigned_account" })).items)
    .toMatchObject([{ id: first.transactionId, accountId: null, accountResolution: "no_match", version: 2 }]);
  expect((await relations.getPurchase(user, group.id)).transactions).toMatchObject([{ id: first.transactionId }]);
});

it("does not upgrade the evidence on a direct manual edit or grant direct reason updates", async () => {
  const { user, send } = await setupEmptyLedger();
  const accountId = await seedAccount(db.admin, user);
  await mapBankAccount(user, accountId);
  const first = await send(kbTossPair(1_000).toss);
  await expect(withConsentClient(user, async (client) => {
    await client.query("update finance.transaction_history set account_resolution='matched' where id=$1", [first.transactionId]);
  })).rejects.toMatchObject({ code: "42501" });
  const ledger = new TransactionsRepository(new UserDatabase(pool));
  expect(await ledger.update(user, first.transactionId!, { expectedVersion: 1, accountId })).toMatchObject({
    id: first.transactionId, accountId, accountResolution: "no_match", version: 2,
  });
});

it("does not use an already committed incomplete receipt as proof for a manual account edit", async () => {
  const { user, send } = await setupEmptyLedger();
  const accountId = await seedAccount(db.admin, user);
  await mapBankAccount(user, accountId);
  const { kb, toss } = kbTossPair(0);
  const first = await send(toss);
  // Model a stale pre-decision receipt already committed in a separate transaction.
  await db.admin.query(
    `insert into finance.notification_receipts
      (user_id,event_id,transaction_id,request_fingerprint,source_app,parser_version,received_at,
       time_needs_review,status,collector_session,match_key,account_id,payment_instrument)
     select user_id,$3,transaction_id,request_fingerprint,'com.kbstar.kbbank','kb-v1',received_at,
       time_needs_review,'linked',collector_session,match_key,$4,payment_instrument
     from finance.notification_receipts where user_id=$1 and event_id=$2`,
    [user, toss.eventId, kb.eventId, accountId],
  );
  const ledger = new TransactionsRepository(new UserDatabase(pool));
  expect(await ledger.update(user, first.transactionId!, { expectedVersion: 1, accountId })).toMatchObject({
    id: first.transactionId, accountId, accountResolution: "no_match", version: 2,
  });
});

it("counts only confirmed unique receipts in the same account ledger and category summary", async () => {
  const { user, send } = await setupEmptyLedger();
  const runId = randomUUID();
  const original: NotificationIngestionInput = {
    eventId: randomUUID(),
    sourceApp: "com.kbstar.kbbank",
    parserVersion: "kb-v1",
    paymentInstrument: "kb-check-card",
    type: "expense",
    amountKrw: 5_000,
    counterpartyName: "모의상점",
    collectorVersion: 1,
    consentVersion: 1,
    receivedAt: new Date(postedAt).toISOString(),
    arrival: { runId, elapsedMs: 10_000 },
  };
  const fresh = (event: NotificationIngestionInput, offset: number): NotificationIngestionInput => ({
    ...event,
    eventId: randomUUID(),
    receivedAt: new Date(postedAt + offset).toISOString(),
    arrival: { runId, elapsedMs: 10_000 + offset },
  });
  const recorded = await send(original);
  expect(recorded.transactionId).toBeTruthy();
  expect(await send(original)).toEqual(recorded);
  const forwarded = {
    ...original,
    sourceApp: "viva.republica.toss",
    parserVersion: "toss-v1",
  } satisfies NotificationIngestionInput;
  expect(await send(fresh(forwarded, 1_000))).toMatchObject({
    status: "linked",
    transactionId: recorded.transactionId,
  });
  expect(await send(fresh({
    ...forwarded,
    paymentInstrument: "unknown",
    amountKrw: 19_800,
    counterpartyName: "모의다른상점",
  }, 2_000))).toMatchObject({ status: "review", transactionId: null });
  expect(await snapshot(user)).toEqual({
    count: 1,
    amount: 5_000,
    receipts: ["linked", "review", "stored"],
    candidates: ["pending", "same"],
  });
  const second = await send(fresh(original, 60_000));
  expect(second.transactionId).toBeTruthy();
  expect(second.transactionId).not.toBe(recorded.transactionId);
  expect(await snapshot(user)).toEqual({
    count: 2,
    amount: 10_000,
    receipts: ["linked", "review", "stored", "stored"],
    candidates: ["pending", "same"],
  });
  const database = new UserDatabase(pool);
  const range = { from: "2026-11-02", to: "2026-11-02" };
  const rows = await new TransactionsRepository(database).list(user, range);
  expect(rows.items.map((entry) => entry.id).sort()).toEqual(
    [recorded.transactionId, second.transactionId].sort(),
  );
  const totals = { count: 2, expenseKrw: 10_000, incomeKrw: 0 };
  const summary = await new LedgerSummaryRepository(database).get(user, {
    ...range,
    groupBy: "category",
  });
  expect(summary.groupBy).toBe("category");
  expect(summary.totals).toMatchObject(totals);
  expect(summary.buckets).toMatchObject([{ key: "uncategorized", totals }]);
});

// Replay the native serializer output; the last controls vary only account/time evidence at the server.
it.skipIf(process.env.RUN_TOSS_PAYMENT_REPLAY !== "1").each(tossReplayCases)(
  "Toss parser to ledger: $name",
  async ({ name, id, instrument, second, count, suffix, delay }) => {
    const artifact = JSON.parse(
      await readFile(
        new URL(
          "../../apps/mobile/dist/native-tests/toss-payment-replay.json",
          import.meta.url,
        ),
        "utf8",
      ),
    ) as Record<
      string,
      { decision: string; accountHint?: string | null; payload?: unknown }
    >;
    const kb = NotificationIngestionInputSchema.parse(
      artifact.kbWithdrawal?.payload,
    );
    expect(artifact.kbWithdrawal?.decision).toBe("record");
    expect(kb).toMatchObject({
      sourceApp: "com.kbstar.kbbank",
      type: "expense",
      amountKrw: 19_800,
      counterpartyName: "한일마트",
      accountSuffix: "321",
      paymentInstrument: "kb-check-card",
    });
    const replay = artifact[id];
    expect(replay?.decision).toBe("record");
    const { user, send } = await setupEmptyLedger();
    const saved = await send(kb);
    expect(saved.status ?? "stored").toBe("stored");
    const toss = NotificationIngestionInputSchema.parse(replay?.payload);
    expect(toss).toMatchObject({
      sourceApp: "viva.republica.toss",
      type: "expense",
      amountKrw: 19_800,
      counterpartyName: "한일마트",
      paymentInstrument: instrument,
    });
    expect(toss.accountSuffix).toBeUndefined();
    expect(toss.transactionTime).toBeUndefined();
    expect(toss.arrival?.runId).toBe(kb.arrival?.runId);
    const receipt = await send({
      ...toss,
      ...(suffix ? { accountSuffix: suffix } : {}),
      ...(delay
        ? {
            receivedAt: new Date(
              Date.parse(kb.receivedAt) + delay,
            ).toISOString(),
            arrival: {
              ...toss.arrival!,
              elapsedMs: kb.arrival!.elapsedMs + delay,
            },
          }
        : {}),
    });
    expect(receipt.status ?? "stored").toBe(second);
    if (second === "review") expect(receipt.transactionId).toBeNull();
    else
      expect(receipt.transactionId === saved.transactionId).toBe(
        second === "linked",
      );
    const result = await snapshot(user);
    expect(result).toEqual({
      count,
      amount: count * 19_800,
      receipts: [second, "stored"],
      candidates:
        second === "linked" ? ["same"] : second === "review" ? ["pending"] : [],
    });
    console.info(
      JSON.stringify({
        name,
        paymentInstrument: instrument,
        serverSecond: second,
        injectedSuffix: !!suffix,
        ...result,
      }),
    );
  },
);
