import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UserDatabase } from "../../apps/api/src/core/user-database.js";
import { NotificationTransactionsRepository } from "../../apps/api/src/notification-transactions/notification-transactions.repository.js";
import { TransactionsRepository } from "../../apps/api/src/transactions/transactions.repository.js";
import type { NotificationIngestionInput } from "@account-book/contracts";
import type { CoreDatabase } from "./support/core-database.js";
import { asCoreRole } from "./support/core-database.js";
import { seedUser } from "./support/core-fixtures.js";
import { seedAccount } from "./support/core-fixtures.js";
import { SourceMappingsRepository } from "../../apps/api/src/source-mappings/source-mappings.repository.js";
import { ClassificationRulesRepository } from "../../apps/api/src/classification-rules/classification-rules.repository.js";
import { CategoriesRepository } from "../../apps/api/src/categories/categories.repository.js";
import { seedCategory } from "./support/core-fixtures.js";
import { NotificationReviewsRepository } from "../../apps/api/src/notification-transactions/notification-reviews.repository.js";
import {
  changeCollector,
  seedCollectorSession,
} from "./support/collector-fixtures.js";
import {
  CONSENT_URL,
  changeConsent,
  consentClient,
  openNotificationConsentDatabase,
  withConsentClient,
} from "./support/notification-consent-fixtures.js";

describe("atomic notification ingestion with real RLS", () => {
  let db: CoreDatabase,
    pool: Pool,
    repo: NotificationTransactionsRepository,
    ledger: TransactionsRepository;
  beforeAll(async () => {
    db = await openNotificationConsentDatabase(true);
    const password = randomBytes(24).toString("hex");
    await db.admin.query(
      `create role notification_ingestion_runner login password '${password}' in role app_api`,
    );
    const url = new URL(CONSENT_URL);
    url.username = "notification_ingestion_runner";
    url.password = password;
    pool = new Pool({ connectionString: url.href, max: 4 });
    const database = new UserDatabase(pool);
    repo = new NotificationTransactionsRepository(database, true);
    ledger = new TransactionsRepository(database);
  });
  afterAll(async () => {
    await pool?.end();
    if (db) {
      await db.admin.query("drop role notification_ingestion_runner");
      await db.close();
    }
  });
  /** @returns 독립 합성 회원·Android 세션과 선택한 장부 기준. */
  async function setup(zone = "Asia/Seoul") {
    const user = await seedUser(db.admin),
      sid = await seedCollectorSession(db.admin, user);
    await withConsentClient(user, async (c) => {
      await changeConsent(c, sid, 0);
      await changeCollector(c, sid, 0);
      await c.query(
        'insert into "user".ledger_time_history(user_id,time_zone) values($1,$2)',
        [user, zone],
      );
    });
    return { user, sid };
  }
  /** @returns 실제 계좌/이름이 아닌 합성 정규화 입력. */
  function input(): NotificationIngestionInput {
    return {
      eventId: randomUUID(),
      collectorVersion: 1,
      consentVersion: 1,
      sourceApp: "com.kbstar.kbbank",
      parserVersion: "kb-v1",
      type: "expense",
      amountKrw: 20_000,
      counterpartyName: "합성 상점",
      receivedAt: "2026-11-02T01:00:00.000Z",
    };
  }
  it("applies only enabled new-event rules, previews without writes, and clears provenance on manual category edit", async () => {
    const a = await setup(),
      categoryId = await seedCategory(db.admin, a.user),
      otherCategory = await seedCategory(db.admin, a.user),
      rules = new ClassificationRulesRepository(new UserDatabase(pool));
    const draft = {
      id: randomUUID(),
      expectedVersion: 0,
      name: "합성 분류",
      enabled: false,
      kind: "expense" as const,
      categoryId,
      counterparties: ["합성 상점"],
      accountId: null,
      sourceApp: null,
      minAmount: 20000,
      maxAmount: 20000,
      weekdays: [],
      startTime: null,
      endTime: null,
    };
    await rules.save(a.user, draft);
    const first = await repo.create(a.user, a.sid, input());
    expect((await ledger.list(a.user, {})).items[0]?.categoryId).toBeNull();
    const preview = await rules.preview(a.user, {
      rule: { ...draft, enabled: true },
      transactionId: first.transactionId,
    });
    expect(preview).toMatchObject({ categoryId, outcome: "matched" });
    expect((await rules.list(a.user)).items[0]?.enabled).toBe(false);
    await rules.save(a.user, { ...draft, expectedVersion: 1, enabled: true });
    const next = await repo.create(a.user, a.sid, input());
    const rows = (await ledger.list(a.user, {})).items;
    expect(
      rows.find((t) => t.id === first.transactionId)?.categoryId,
    ).toBeNull();
    const classified = rows.find((t) => t.id === next.transactionId)!;
    expect(classified).toMatchObject({
      categoryId,
      classification: { ruleId: draft.id, ruleVersion: 2 },
    });
    const edited = await ledger.update(a.user, classified.id, {
      expectedVersion: classified.version,
      categoryId: otherCategory,
    });
    expect(edited.classification).toBeUndefined();
    await rules.save(a.user, { ...draft, expectedVersion: 2, enabled: false });
    expect(
      (await ledger.list(a.user, {})).items.find((t) => t.id === edited.id)
        ?.categoryId,
    ).toBe(otherCategory);
  });
  it("isolates rule ownership, category kind and optimistic writes; archiving disables rules", async () => {
    const a = await setup(),
      b = await setup(),
      categoryId = await seedCategory(db.admin, a.user),
      rules = new ClassificationRulesRepository(new UserDatabase(pool)),
      categories = new CategoriesRepository(new UserDatabase(pool));
    const draft = {
      id: randomUUID(),
      expectedVersion: 0,
      name: "합성",
      enabled: true,
      kind: "expense" as const,
      categoryId,
      counterparties: ["합성 상점"],
      accountId: null,
      sourceApp: null,
      minAmount: null,
      maxAmount: null,
      weekdays: [],
      startTime: null,
      endTime: null,
    };
    await expect(rules.save(b.user, draft)).rejects.toMatchObject({
      code: "LEDGER_NOT_FOUND",
    });
    await expect(
      rules.save(a.user, { ...draft, kind: "income" }),
    ).rejects.toMatchObject({ code: "LEDGER_NOT_FOUND" });
    await rules.save(a.user, draft);
    expect((await rules.list(b.user)).items).toEqual([]);
    await expect(rules.save(a.user, draft)).rejects.toMatchObject({
      code: "LEDGER_VERSION_CONFLICT",
    });
    // Raw SQL deliberately omits owner predicates: RLS itself must isolate rules.
    await asCoreRole(db.admin, "app_api", b.user, async () => {
      expect(
        (await db.admin.query("select * from finance.classification_rules"))
          .rows,
      ).toEqual([]);
      expect(
        (
          await db.admin.query(
            "update finance.classification_rules set enabled=false where id=$1 returning id",
            [draft.id],
          )
        ).rowCount,
      ).toBe(0);
    });
    await expect(
      asCoreRole(db.admin, "app_session_bff", a.user, () =>
        db.admin.query("select * from finance.classification_rules"),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    const event = await repo.create(a.user, a.sid, input());
    await expect(
      rules.preview(b.user, {
        rule: draft,
        transactionId: event.transactionId,
      }),
    ).rejects.toMatchObject({ code: "LEDGER_NOT_FOUND" });
    await categories.archive(a.user, categoryId, { expectedVersion: 1 });
    expect((await rules.list(a.user)).items[0]).toMatchObject({
      enabled: false,
      version: 2,
    });
    await expect(
      rules.save(a.user, { ...draft, expectedVersion: 2 }),
    ).rejects.toMatchObject({ code: "LEDGER_CATEGORY_UNAVAILABLE" });
    await db.admin.query(
      "update finance.transaction_categories set archived_at=null where user_id=$1 and id=$2",
      [a.user, categoryId],
    );
    expect((await rules.list(a.user)).items[0]?.enabled).toBe(false);
  });
  it("leaves conflicting categories and estimated-time conditions unclassified", async () => {
    const a = await setup(),
      c1 = await seedCategory(db.admin, a.user),
      c2 = await seedCategory(db.admin, a.user),
      rules = new ClassificationRulesRepository(new UserDatabase(pool));
    const draft = {
      id: randomUUID(),
      expectedVersion: 0,
      name: "합성",
      enabled: true,
      kind: "expense" as const,
      categoryId: c1,
      counterparties: ["합성 상점"],
      accountId: null,
      sourceApp: null,
      minAmount: null,
      maxAmount: null,
      weekdays: [1],
      startTime: null,
      endTime: null,
    };
    await rules.save(a.user, draft);
    await repo.create(a.user, a.sid, input());
    expect((await ledger.list(a.user, {})).items[0]?.categoryId).toBeNull();
    await rules.save(a.user, { ...draft, expectedVersion: 1, weekdays: [] });
    await rules.save(a.user, {
      ...draft,
      id: randomUUID(),
      categoryId: c2,
      weekdays: [],
    });
    const event = await repo.create(a.user, a.sid, input());
    expect(
      (await ledger.list(a.user, {})).items.find(
        (t) => t.id === event.transactionId,
      )?.categoryId,
    ).toBeNull();
  });
  it("caps new rules at 100 while keeping existing rules editable", async () => {
    const a = await setup(),
      categoryId = await seedCategory(db.admin, a.user),
      rules = new ClassificationRulesRepository(new UserDatabase(pool));
    await db.admin.query(
      "insert into finance.classification_rules(user_id,id,name,kind,category_id,counterparties) select $1,gen_random_uuid(),'합성 '||n,'expense',$2,array['합성 상점'] from generate_series(1,100) n",
      [a.user, categoryId],
    );
    const items = (await rules.list(a.user)).items;
    expect(items).toHaveLength(100);
    const { version, updatedAt, ...fields } = items[0]!;
    void updatedAt;
    await expect(
      rules.save(a.user, { ...fields, id: randomUUID(), expectedVersion: 0 }),
    ).rejects.toMatchObject({ code: "LEDGER_VALIDATION_FAILED" });
    expect(
      await rules.save(a.user, {
        ...fields,
        name: "수정 가능",
        expectedVersion: version,
      }),
    ).toMatchObject({ name: "수정 가능", version: 2 });
  });
  it.each([["expense", "합성 상점"], ["income", null]] as const)(
    "saves one unassigned KB %s ledger row even under concurrent retries", async (type, counterpartyName) => {
    const a = await setup(),
      value = { ...input(), type, counterpartyName };
    const receipts = await Promise.all([
      repo.create(a.user, a.sid, value),
      repo.create(a.user, a.sid, value),
    ]);
    expect(receipts[0]).toEqual(receipts[1]);
    expect(receipts[0]!.timeNeedsReview).toBe(true);
    expect(await repo.get(a.user, a.sid, value.eventId)).toEqual(receipts[0]);
    const rows = (await ledger.list(a.user, {})).items;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: type,
      amountKrw: 20_000,
      accountId: null,
      categoryId: null,
      counterpartyName,
      time: {
        source: "device_received",
        occurredAt: value.receivedAt,
        ledgerTimeZone: "Asia/Seoul",
      },
    });
  });
  it("links a safe bank/Toss pair once and supports an explicit separate correction without editing the original", async () => {
    const a = await setup(),
      reviews = new NotificationReviewsRepository(new UserDatabase(pool)),
      runId = randomUUID();
    const first = await repo.create(a.user, a.sid, {
      ...input(),
      paymentInstrument: "kb-check-card",
      arrival: { runId, elapsedMs: 10000 },
    });
    const second = await repo.create(a.user, a.sid, {
      ...input(),
      sourceApp: "viva.republica.toss",
      parserVersion: "toss-v1",
      paymentInstrument: "kb-check-card",
      receivedAt: "2026-11-02T01:00:05.000Z",
      arrival: { runId, elapsedMs: 15000 },
    });
    expect(second).toMatchObject({
      status: "linked",
      transactionId: first.transactionId,
    });
    expect((await ledger.list(a.user, {})).items).toHaveLength(1);
    const row = (await reviews.list(a.user, { state: "same" })).items[0]!;
    expect(row.state).toBe("same");
    const split = await reviews.resolve(a.user, row.id, {
      action: "separate",
      expectedVersion: row.version,
      transactionVersion: row.possible[0]!.version,
    });
    expect(split.receipt.transactionId).not.toBe(first.transactionId);
    expect((await ledger.list(a.user, {})).items).toHaveLength(2);
    await expect(
      reviews.resolve(a.user, row.id, {
        action: "separate",
        expectedVersion: row.version,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("holds a delayed or uncertain pair outside totals and resolves exactly once under races", async () => {
    const a = await setup(),
      reviews = new NotificationReviewsRepository(new UserDatabase(pool));
    await repo.create(a.user, a.sid, input());
    const second = await repo.create(a.user, a.sid, {
      ...input(),
      sourceApp: "viva.republica.toss",
      parserVersion: "toss-v1",
      receivedAt: "2026-11-02T02:00:00.000Z",
    });
    expect(second).toMatchObject({ status: "review", transactionId: null });
    expect((await ledger.list(a.user, {})).items).toHaveLength(1);
    const row = (await reviews.list(a.user)).items[0]!;
    const resolved = await Promise.allSettled([
      reviews.resolve(a.user, row.id, {
        action: "separate",
        expectedVersion: 1,
      }),
      reviews.resolve(a.user, row.id, {
        action: "separate",
        expectedVersion: 1,
      }),
    ]);
    expect(resolved.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await ledger.list(a.user, {})).items).toHaveLength(2);
    const stored = await db.admin.query(
      "select proposed from finance.notification_review_candidates where id=$1",
      [row.id],
    );
    expect(stored.rows[0].proposed).toBe(null);
  });
  it("isolates review candidates and clears unresolved copies on consent withdrawal", async () => {
    const a = await setup(),
      b = await setup(),
      reviews = new NotificationReviewsRepository(new UserDatabase(pool));
    await repo.create(a.user, a.sid, input());
    const second = await repo.create(a.user, a.sid, {
      ...input(),
      sourceApp: "viva.republica.toss",
    });
    expect((await reviews.list(b.user)).items).toHaveLength(0);
    await expect(
      reviews.resolve(b.user, second.eventId, {
        action: "separate",
        expectedVersion: 1,
      }),
    ).rejects.toMatchObject({ status: 404 });
    await withConsentClient(a.user, (c) =>
      changeConsent(c, a.sid, 1, "withdraw"),
    );
    expect((await reviews.list(a.user)).items).toHaveLength(0);
    expect(await repo.get(a.user, a.sid, second.eventId)).toMatchObject({
      status: "discarded",
      transactionId: null,
    });
    expect((await ledger.list(a.user, {})).items).toHaveLength(1);
  });
  it("keeps contradictory known suffixes separate even before account mapping", async () => {
    const a = await setup(),
      runId = randomUUID();
    await repo.create(a.user, a.sid, {
      ...input(),
      accountSuffix: "1234",
      arrival: { runId, elapsedMs: 1000 },
    });
    const next = await repo.create(a.user, a.sid, {
      ...input(),
      sourceApp: "viva.republica.toss",
      accountSuffix: "9234",
      receivedAt: "2026-11-02T01:00:02.000Z",
      arrival: { runId, elapsedMs: 3000 },
    });
    expect(next.status).not.toBe("linked");
    expect((await ledger.list(a.user, {})).items).toHaveLength(2);
  });
  it("can link a remaining repeated candidate to the transaction newly confirmed by the user", async () => {
    const a = await setup(),
      reviews = new NotificationReviewsRepository(new UserDatabase(pool));
    await repo.create(a.user, a.sid, input());
    const second = await repo.create(a.user, a.sid, {
      ...input(),
      sourceApp: "viva.republica.toss",
    });
    const third = await repo.create(a.user, a.sid, {
      ...input(),
      sourceApp: "com.kakaobank.channel",
      parserVersion: "kakao-v1",
    });
    const saved = await reviews.resolve(a.user, second.eventId, {
      action: "separate",
      expectedVersion: 1,
    });
    const newRow = (await ledger.list(a.user, {})).items.find(
      (t) => t.id === saved.receipt.transactionId,
    )!;
    await reviews.resolve(a.user, third.eventId, {
      action: "same",
      expectedVersion: 1,
      transactionId: newRow.id,
      transactionVersion: newRow.version,
    });
    expect((await ledger.list(a.user, {})).items).toHaveLength(2);
  });
  it("paginates linked history separately without blocking pending review", async () => {
    const a = await setup(),
      reviews = new NotificationReviewsRepository(new UserDatabase(pool));
    const first = await repo.create(a.user, a.sid, input());
    for (let i = 0; i < 52; i++) {
      const eventId = randomUUID();
      await db.admin.query(
        `insert into finance.notification_receipts(user_id,event_id,transaction_id,request_fingerprint,source_app,parser_version,received_at,time_needs_review,status)
        values($1,$2,$3,$4,'viva.republica.toss','toss-v1',now()::timestamp(3),true,'linked')`,
        [a.user, eventId, first.transactionId, Buffer.alloc(32, 1)],
      );
      await db.admin.query(
        "insert into finance.notification_review_candidates(user_id,id,collector_session,possible_ids,state) values($1,$2,$3,$4,'same')",
        [a.user, eventId, a.sid, [first.transactionId]],
      );
    }
    const one = await reviews.list(a.user, { state: "same" });
    expect(one.items).toHaveLength(50);
    expect(one.nextCursor).not.toBeNull();
    const two = await reviews.list(a.user, {
      state: "same",
      cursor: one.nextCursor!,
    });
    expect(two.items).toHaveLength(2);
    expect(two.nextCursor).toBeNull();
    expect((await reviews.list(a.user)).items).toHaveLength(0);
  });
  it("serializes time edits and incoming comparisons without a reverse lock order", async () => {
    const a = await setup(),
      first = await repo.create(a.user, a.sid, input());
    const result = await Promise.allSettled([
      ledger.update(a.user, first.transactionId!, {
        expectedVersion: 1,
        time: {
          occurredAt: "2026-11-02T01:00:00.000Z",
          precision: "minute",
          sourceTimeZone: "Asia/Seoul",
        },
      }),
      repo.create(a.user, a.sid, {
        ...input(),
        sourceApp: "viva.republica.toss",
      }),
    ]);
    expect(result.every((r) => r.status === "fulfilled")).toBe(true);
  });
  it("refuses linking a cash notification to an opening balance", async () => {
    const a = await setup(),
      reviews = new NotificationReviewsRepository(new UserDatabase(pool)),
      account = await seedAccount(db.admin, a.user);
    await repo.create(a.user, a.sid, input());
    const candidate = await repo.create(a.user, a.sid, {
      ...input(),
      sourceApp: "viva.republica.toss",
    });
    const opening = (
      await db.admin.query(
        "insert into finance.transaction_history(user_id,account_id,kind,amount_krw,occurred_on,opening_direction) values($1,$2,'opening_balance',20000,'2026-11-02','asset') returning id",
        [a.user, account],
      )
    ).rows[0].id;
    await expect(
      reviews.resolve(a.user, candidate.eventId, {
        action: "same",
        expectedVersion: 1,
        transactionId: opening,
        transactionVersion: 1,
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect((await reviews.list(a.user)).items).toHaveLength(1);
  });
  it("preserves review access after a user edits a linked counterparty to 200 characters", async () => {
    const a = await setup(),
      reviews = new NotificationReviewsRepository(new UserDatabase(pool)),
      runId = randomUUID();
    const first = await repo.create(a.user, a.sid, {
      ...input(),
      paymentInstrument: "kb-check-card",
      arrival: { runId, elapsedMs: 1000 },
    });
    await repo.create(a.user, a.sid, {
      ...input(),
      sourceApp: "viva.republica.toss",
      parserVersion: "toss-v1",
      paymentInstrument: "kb-check-card",
      receivedAt: "2026-11-02T01:00:02.000Z",
      arrival: { runId, elapsedMs: 3000 },
    });
    await ledger.update(a.user, first.transactionId!, {
      expectedVersion: 1,
      counterpartyName: "가".repeat(200),
    });
    const row = (await reviews.list(a.user, { state: "same" })).items[0]!;
    expect(row.proposed.counterpartyName).toHaveLength(200);
    await reviews.resolve(a.user, row.id, {
      action: "separate",
      expectedVersion: row.version,
      transactionVersion: row.possible[0]!.version,
    });
    expect((await ledger.list(a.user, {})).items).toHaveLength(2);
  });
  it("never auto-links multiple repetitions, another capture run, or a corrected wall clock", async () => {
    for (const mode of ["multiple", "run", "clock"]) {
      const a = await setup(),
        runId = randomUUID();
      await repo.create(a.user, a.sid, {
        ...input(),
        paymentInstrument: "kb-check-card",
        arrival: { runId, elapsedMs: 1000 },
      });
      if (mode === "multiple")
        await repo.create(a.user, a.sid, {
          ...input(),
          paymentInstrument: "kb-check-card",
          arrival: { runId, elapsedMs: 1200 },
        });
      const result = await repo.create(a.user, a.sid, {
        ...input(),
        sourceApp: "viva.republica.toss",
        parserVersion: "toss-v1",
        paymentInstrument: "kb-check-card",
        receivedAt: "2026-11-02T01:00:02.000Z",
        arrival: {
          runId: mode === "run" ? randomUUID() : runId,
          elapsedMs: mode === "clock" ? 1000 : 3000,
        },
      });
      expect(result.status).toBe("review");
    }
  });
  it("maps only unique enabled source clues and keeps conflicting/archived mappings unassigned", async () => {
    const a = await setup(),
      b = await setup(),
      account = await seedAccount(db.admin, a.user),
      other = await seedAccount(db.admin, a.user);
    const mappings = new SourceMappingsRepository(new UserDatabase(pool));
    const save = {
      id: randomUUID(),
      expectedVersion: 0,
      sourceApp: "com.kbstar.kbbank",
      parserVersion: "kb-v1" as const,
      accountSuffix: "569",
      accountId: account,
      enabled: true,
    };
    const row = await mappings.save(a.user, save);
    expect((await mappings.list(b.user)).items).toEqual([]);
    await expect(
      mappings.save(b.user, { ...save, id: randomUUID() }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(mappings.save(a.user, save)).rejects.toMatchObject({
      status: 409,
    });
    const first = await repo.create(a.user, a.sid, {
      ...input(),
      accountSuffix: "569",
    });
    expect(
      (await ledger.list(a.user, {})).items.find(
        (t) => t.id === first.transactionId,
      )?.accountId,
    ).toBe(account);
    await mappings.save(a.user, {
      ...save,
      id: randomUUID(),
      accountId: other,
    });
    const second = await repo.create(a.user, a.sid, {
      ...input(),
      accountSuffix: "569",
    });
    expect(
      (await ledger.list(a.user, {})).items.find(
        (t) => t.id === second.transactionId,
      )?.accountId,
    ).toBe(null);
    expect(
      (await ledger.list(a.user, {})).items.find(
        (t) => t.id === second.transactionId,
      )?.accountResolution,
    ).toBe("ambiguous");
    await mappings.save(a.user, {
      ...save,
      expectedVersion: row.version,
      enabled: false,
    });
    const third = await repo.create(a.user, a.sid, {
      ...input(),
      accountSuffix: "569",
    });
    expect(
      (await ledger.list(a.user, {})).items.find(
        (t) => t.id === third.transactionId,
      )?.accountId,
    ).toBe(other);
    await db.admin.query(
      "update finance.accounts set archived_at=now() where id=$1",
      [other],
    );
    const fourth = await repo.create(a.user, a.sid, {
      ...input(),
      accountSuffix: "569",
    });
    expect(
      (await ledger.list(a.user, {})).items.find(
        (t) => t.id === fourth.transactionId,
      )?.accountId,
    ).toBe(null);
    expect(
      (await ledger.list(a.user, {})).items.find(
        (t) => t.id === fourth.transactionId,
      )?.accountResolution,
    ).toBe("archived");
    await expect(
      mappings.save(a.user, { ...save, id: randomUUID(), accountId: other }),
    ).rejects.toMatchObject({ status: 409 });
    // v3 may receive only the minimal suffix, never a masked or complete number.
    await expect(
      repo.create(a.user, a.sid, { ...input(), accountSuffix: "123456789" }),
    ).rejects.toMatchObject({ status: 400 });
  });
  it("stores synthetic NH/MG message events once with no guessed account, category or transaction time", async () => {
    const { user, sid } = await setup();
    const synthetic = new NotificationTransactionsRepository(new UserDatabase(pool), true, {
      userId: user, sourceApp: "com.android.shell",
    });
    const examples = [
      ["income", 3210, "가상인"], ["expense", 710, "UMS수수료"],
      ["expense", 4321, "(주)가상상점"], ["expense", 230, "입출금알림수수료"],
    ] as const;
    for (const [type, amountKrw, counterpartyName] of examples) {
      const value: NotificationIngestionInput = { ...input(), type, amountKrw, counterpartyName,
        sourceApp: "com.android.shell", parserVersion: "financial-message-v1" };
      const receipt = await synthetic.create(user, sid, value);
      expect(receipt).toMatchObject({ timeNeedsReview: true });
      expect(receipt.transactionId).not.toBeNull();
      expect(await synthetic.create(user, sid, value)).toEqual(receipt);
    }
    const { items } = await ledger.list(user, {});
    expect(items).toHaveLength(4);
    for (const [kind, amountKrw, counterpartyName] of examples)
      expect(items.find(row => row.counterpartyName === counterpartyName)).toMatchObject({
        kind, amountKrw, accountId: null, categoryId: null, time: { source: "device_received" },
      });
  });
  it("rejects same event with changed financial values but accepts a new event", async () => {
    const a = await setup(),
      value = input();
    await repo.create(a.user, a.sid, value);
    await expect(
      repo.create(a.user, a.sid, { ...value, amountKrw: 20_001 }),
    ).rejects.toMatchObject({
      status: 409,
      code: "LEDGER_IDEMPOTENCY_CONFLICT",
    });
    await expect(
      repo.create(a.user, a.sid, { ...value, paymentInstrument: "kb-check-card" }),
    ).rejects.toMatchObject({ status: 409, code: "LEDGER_IDEMPOTENCY_CONFLICT" });
    await repo.create(a.user, a.sid, { ...value, eventId: randomUUID() });
    expect((await ledger.list(a.user, {})).items).toHaveLength(2);
  });
  it("does not overwrite an edited or soft-deleted transaction on replay", async () => {
    const a = await setup(),
      value = input(),
      receipt = await repo.create(a.user, a.sid, value);
    // 이 시나리오는 중복 후보가 아닌 새 거래를 생성해야 한다. 실패하면 후속 쓰기를 하지 않는다.
    if (receipt.transactionId === null)
      throw new Error("Expected a created transaction");
    await ledger.update(a.user, receipt.transactionId, {
      expectedVersion: 1,
      memo: "사용자 수정",
    });
    expect(await repo.create(a.user, a.sid, value)).toEqual(receipt);
    expect((await ledger.list(a.user, {})).items[0]).toMatchObject({
      memo: "사용자 수정",
      version: 2,
    });
    await ledger.remove(a.user, receipt.transactionId, { expectedVersion: 2 });
    expect(await repo.create(a.user, a.sid, value)).toEqual(receipt);
    expect((await ledger.list(a.user, {})).items).toEqual([]);
  });
  it("denies revoked consent and old collector generations, but keeps result lookup after stopping", async () => {
    const a = await setup(),
      value = input(),
      receipt = await repo.create(a.user, a.sid, value);
    await withConsentClient(a.user, (c) =>
      changeConsent(c, a.sid, 1, "withdraw"),
    );
    await expect(repo.create(a.user, a.sid, input())).rejects.toMatchObject({
      code: "AUTH_SESSION_EXPIRED",
    });
    expect(await repo.get(a.user, a.sid, value.eventId)).toEqual(receipt);
    await withConsentClient(a.user, (c) => changeConsent(c, a.sid, 2));
    expect(
      await repo.create(a.user, a.sid, { ...value, consentVersion: 3 }),
    ).toEqual(receipt);
    const other = await seedCollectorSession(db.admin, a.user);
    await withConsentClient(a.user, async (c) => {
      await changeConsent(c, other, 0);
      await changeCollector(c, other, 1, "activate", true);
    });
    await expect(
      repo.create(a.user, a.sid, { ...input(), consentVersion: 3 }),
    ).rejects.toMatchObject({ code: "AUTH_SESSION_EXPIRED" });
    await repo.create(a.user, other, { ...input(), collectorVersion: 2 });
  });
  it("does not save when a concurrent withdrawal commits before the authority lock", async () => {
    const a = await setup();
    const withdrawing = await consentClient(a.user);
    try {
      await changeConsent(withdrawing, a.sid, 1, "withdraw");
      // 철회 transaction이 동의 행을 잡은 동안 실제 접수 요청이 기다리는지 확인한다.
      const pending = repo.create(a.user, a.sid, input()).then(
        (value) => ({ value, error: undefined }),
        (error) => ({ value: undefined, error }),
      );
      await expect
        .poll(
          async () => {
            const result = await db.admin
              .query(`select count(*)::int n from pg_stat_activity
          where usename='notification_ingestion_runner' and wait_event_type='Lock'`);
            return result.rows[0].n;
          },
          { timeout: 700, interval: 10 },
        )
        .toBe(1);
      await withdrawing.query("commit");
      expect((await pending).error).toMatchObject({
        code: "AUTH_SESSION_EXPIRED",
      });
      expect((await ledger.list(a.user, {})).items).toEqual([]);
    } finally {
      await withdrawing.query("rollback");
      await withdrawing.end();
    }
  });
  it("isolates users and rejects invalid, revoked and web sessions", async () => {
    const a = await setup(),
      b = await setup(),
      value = input();
    await repo.create(a.user, a.sid, value);
    await expect(repo.get(b.user, b.sid, value.eventId)).rejects.toMatchObject({
      status: 404,
    });
    await expect(repo.create(b.user, a.sid, input())).rejects.toMatchObject({
      code: "AUTH_SESSION_EXPIRED",
    });
    const web = await seedCollectorSession(db.admin, a.user, "web");
    await expect(repo.create(a.user, web, input())).rejects.toMatchObject({
      code: "AUTH_SESSION_EXPIRED",
    });
    await db.admin.query(
      "update app_private.auth_sessions set revoked_at=now() where id=$1",
      [a.sid],
    );
    await expect(repo.create(a.user, a.sid, input())).rejects.toMatchObject({
      code: "AUTH_SESSION_EXPIRED",
    });
    await expect(repo.get(a.user, a.sid, value.eventId)).rejects.toMatchObject({
      code: "AUTH_SESSION_EXPIRED",
    });
  });
  it("uses notification time over arrival and the owner's residence date", async () => {
    const a = await setup("America/New_York"),
      value = {
        ...input(),
        transactionTime: {
          occurredAt: "2026-11-02T00:30:00.000Z",
          precision: "minute" as const,
          sourceTimeZone: "Asia/Seoul",
        },
      };
    expect((await repo.create(a.user, a.sid, value)).timeNeedsReview).toBe(
      false,
    );
    expect((await ledger.list(a.user, {})).items[0]).toMatchObject({
      occurredOn: "2026-11-01",
      time: {
        source: "notification",
        occurredAt: value.transactionTime.occurredAt,
      },
    });
  });
  it("requires time review after a residence change and leaves no partial writes", async () => {
    const a = await setup();
    await withConsentClient(a.user, (c) =>
      c.query(
        "insert into \"user\".ledger_time_history(user_id,time_zone) values($1,'UTC')",
        [a.user],
      ),
    );
    await expect(repo.create(a.user, a.sid, input())).rejects.toMatchObject({
      code: "LEDGER_TIME_REVIEW_REQUIRED",
    });
    expect((await ledger.list(a.user, {})).items).toEqual([]);
    expect(
      (
        await db.admin.query(
          "select count(*)::int n from finance.notification_receipts where user_id=$1",
          [a.user],
        )
      ).rows[0].n,
    ).toBe(0);
  });
  it("rolls back a ledger insertion if receipt persistence fails", async () => {
    const a = await setup();
    await db.admin.query(
      "create function finance.test_reject_receipt() returns trigger language plpgsql as $$ begin raise exception 'synthetic failure'; end $$; create trigger test_reject before insert on finance.notification_receipts for each row execute function finance.test_reject_receipt()",
    );
    try {
      await expect(repo.create(a.user, a.sid, input())).rejects.toMatchObject({
        code: "LEDGER_SERVICE_UNAVAILABLE",
      });
    } finally {
      await db.admin.query(
        "drop trigger test_reject on finance.notification_receipts; drop function finance.test_reject_receipt()",
      );
    }
    expect((await ledger.list(a.user, {})).items).toEqual([]);
  });
  it("is disabled by default and does not persist with the existing preview-only notice", async () => {
    const a = await setup(),
      disabled = new NotificationTransactionsRepository(new UserDatabase(pool));
    await expect(disabled.create(a.user, a.sid, input())).rejects.toMatchObject(
      { status: 503 },
    );
    await expect(
      disabled.get(a.user, a.sid, randomUUID()),
    ).rejects.toMatchObject({ status: 503 });
    expect((await ledger.list(a.user, {})).items).toEqual([]);
  });
});
