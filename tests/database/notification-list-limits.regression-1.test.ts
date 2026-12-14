import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UserDatabase } from "../../apps/api/src/core/user-database.js";
import { NotificationTransactionsRepository } from "../../apps/api/src/notification-transactions/notification-transactions.repository.js";
import { NotificationReviewsRepository } from "../../apps/api/src/notification-transactions/notification-reviews.repository.js";
import { TransactionsRepository } from "../../apps/api/src/transactions/transactions.repository.js";
import type { NotificationIngestionInput } from "@account-book/contracts";
import type { CoreDatabase } from "./support/core-database.js";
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

describe("notification list capacity regressions with real PostgreSQL", () => {
  let db: CoreDatabase,
    pool: Pool,
    repo: NotificationTransactionsRepository,
    ledger: TransactionsRepository;
  beforeAll(async () => {
    db = await openNotificationConsentDatabase(true);
    const password = randomBytes(24).toString("hex");
    await db.admin.query(
      `create role notification_limits_runner login password '${password}' in role app_api`,
    );
    const url = new URL(CONSENT_URL);
    url.username = "notification_limits_runner";
    url.password = password;
    pool = new Pool({ connectionString: url.href, max: 4 });
    repo = new NotificationTransactionsRepository(new UserDatabase(pool), true);
    ledger = new TransactionsRepository(new UserDatabase(pool));
  });
  afterAll(async () => {
    await pool?.end();
    if (db) {
      await db.admin.query("drop role notification_limits_runner");
      await db.close();
    }
  });
  /** 독립 합성 회원·세션을 준비하며 실기기용 DB는 변경하지 않는다. */
  async function setup() {
    const user = await seedUser(db.admin),
      sid = await seedCollectorSession(db.admin, user);
    await withConsentClient(user, async (c) => {
      await changeConsent(c, sid, 0);
      await changeCollector(c, sid, 0);
      await c.query(
        'insert into "user".ledger_time_history(user_id,time_zone) values($1,$2)',
        [user, "Asia/Seoul"],
      );
    });
    return { user, sid };
  }
  /** 합성 알림 입력. 운영 계좌·알림 원문은 사용하지 않는다. */
  function input(): NotificationIngestionInput {
    return {
      eventId: randomUUID(),
      collectorVersion: 1,
      consentVersion: 1,
      sourceApp: "com.kbstar.kbbank",
      parserVersion: "kb-v1",
      type: "expense",
      amountKrw: 20000,
      counterpartyName: "합성 상점",
      receivedAt: "2026-11-02T01:00:00.000Z",
    };
  }
  it("keeps every duplicate-review page below the BFF byte limit without losing candidates", async () => {
    const a = await setup(),
      reviews = new NotificationReviewsRepository(new UserDatabase(pool));
    const possible: string[] = [];
    for (let i = 0; i < 20; i++) {
      const receipt = await repo.create(a.user, a.sid, {
        ...input(),
        amountKrw: i + 1,
      });
      possible.push(receipt.transactionId!);
      await ledger.update(a.user, receipt.transactionId!, {
        expectedVersion: 1,
        memo: "가".repeat(500),
        counterpartyName: "나".repeat(200),
      });
    }
    const expected: string[] = [];
    for (let i = 0; i < 50; i++) {
      const id = randomUUID();
      expected.push(id);
      await db.admin.query(
        `insert into finance.notification_receipts
        (user_id,event_id,transaction_id,request_fingerprint,source_app,parser_version,received_at,time_needs_review,status)
        values($1,$2,$3,$4,'viva.republica.toss','toss-v1',now()::timestamp(3),true,'linked')`,
        [a.user, id, possible[0], Buffer.alloc(32, 1)],
      );
      await db.admin.query(
        "insert into finance.notification_review_candidates(user_id,id,collector_session,possible_ids,state) values($1,$2,$3,$4,'same')",
        [a.user, id, a.sid, possible],
      );
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      const result = await reviews.list(a.user, {
        state: "same",
        ...(cursor ? { cursor } : {}),
      });
      expect(Buffer.byteLength(JSON.stringify(result), "utf8")).toBeLessThan(
        1_048_576,
      );
      expect(result.items.length).toBeGreaterThan(0);
      seen.push(...result.items.map((item) => item.id));
      if (!result.nextCursor) break;
      expect(result.nextCursor).not.toBe(cursor);
      cursor = result.nextCursor;
    }
    expect(seen.sort()).toEqual(expected.sort());
  });
});
