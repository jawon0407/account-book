import {
  NotificationProposalSchema,
  NotificationReviewSchema,
  NotificationReviewQuerySchema,
  ResolveNotificationReviewSchema,
  NotificationReceiptSchema,
  LedgerIdSchema,
  type ResolveNotificationReview,
  type NotificationReviewQuery,
} from "@account-book/contracts";
import { UserDatabase } from "../core/user-database.js";
import { CoreError } from "../core/core-error.js";
import { input } from "../core/validation.js";
import { safeInteger } from "../core/serialization.js";
import { transaction } from "../transactions/transaction-mapping.js";
import { insertNotificationLedger } from "./notification-ledger.js";
// 후보마다 원장 최대 20건이 포함된다. BFF 1 MiB 제한보다 여유 있게 UTF-8 크기로 페이지를 자른다.
const REVIEW_PAGE_BYTES = 512 * 1024;
/** 후보 확정은 version 잠금으로 한 번만 반영한다. 합성 전용 접수와 달리 본인의 이미 저장된 후보 관리는 별도 권한이다. */
export class NotificationReviewsRepository {
  constructor(private readonly database: UserDatabase) {}
  list(userId: string, raw: NotificationReviewQuery = {}) {
    const query = input(NotificationReviewQuerySchema, raw);
    return this.database.run(userId, async (c) => {
      const fetched = (
        await c.query(
          "select * from finance.notification_review_candidates where user_id=$1 and state=$2 and ($3::uuid is null or id>$3) order by id limit 51",
          [userId, query.state ?? "pending", query.cursor ?? null],
        )
      ).rows;
      const rows = fetched.slice(0, 50);
      let nextCursor = fetched.length > 50 ? (rows[49]!.id as string) : null;
      const ids = [
        ...new Set(rows.flatMap((row) => row.possible_ids as string[])),
      ];
      const existing = await c.query(
        "select t.*,t.occurred_on::text from finance.transaction_history t where user_id=$1 and id=any($2::uuid[]) and deleted_at is null order by id",
        [userId, ids],
      );
      const all = new Map(
        existing.rows.map((row) => [row.id, transaction(row)]),
      );
      const items = [];
      let pageBytes = 128; // JSON wrapper, cursor 및 구분자 여유.
      let lastVisitedId: string | null = null;
      for (const row of rows) {
        const possible = (row.possible_ids as string[])
          .map((id) => all.get(id))
          .filter((t) => t !== undefined);
        if (row.state === "same" && !possible.length) {
          lastVisitedId = row.id as string;
          continue;
        }
        const item = NotificationReviewSchema.parse({
          id: row.id,
          version: safeInteger(row.version),
          state: row.state,
          proposed: row.proposed ?? proposalFromTransaction(possible[0]!),
          possible,
        });
        const itemBytes = Buffer.byteLength(JSON.stringify(item), "utf8") + 1;
        if (pageBytes + itemBytes > REVIEW_PAGE_BYTES) {
          // 정상 DB 제약(메모 500자·상대명 200자·비교 20건)에서는 한 후보가 한도를 넘지 않는다.
          if (!items.length)
            throw new CoreError("LEDGER_SERVICE_UNAVAILABLE", 503, true);
          nextCursor = lastVisitedId;
          break;
        }
        items.push(item);
        pageBytes += itemBytes;
        lastVisitedId = row.id as string;
      }
      return { items, nextCursor };
    });
  }
  resolve(userId: string, id: string, raw: ResolveNotificationReview) {
    const key = input(LedgerIdSchema, id),
      value = input(ResolveNotificationReviewSchema, raw);
    return this.database.run(userId, async (c) => {
      await c.query(
        'select user_id from "user".users where user_id=$1 for update',
        [userId],
      );
      const candidate = (
        await c.query(
          "select * from finance.notification_review_candidates where user_id=$1 and id=$2 for update",
          [userId, key],
        )
      ).rows[0];
      if (!candidate) throw new CoreError("LEDGER_NOT_FOUND", 404);
      if (
        !["pending", "same"].includes(candidate.state) ||
        safeInteger(candidate.version) !== value.expectedVersion
      )
        throw new CoreError("LEDGER_VERSION_CONFLICT", 409);
      if (candidate.state === "same" && value.action !== "separate")
        throw new CoreError("LEDGER_VERSION_CONFLICT", 409);
      let transactionId: string;
      if (value.action === "same") {
        const target = (
          await c.query(
            "select id,version from finance.transaction_history where user_id=$1 and id=$2 and deleted_at is null and kind in ('income','expense') for update",
            [userId, value.transactionId],
          )
        ).rows[0];
        if (!target) throw new CoreError("LEDGER_NOT_FOUND", 404);
        if (safeInteger(target.version) !== value.transactionVersion)
          throw new CoreError("LEDGER_VERSION_CONFLICT", 409);
        transactionId = target.id;
      } else {
        let proposed = candidate.proposed;
        if (candidate.state === "same") {
          const target = (
            await c.query(
              "select t.*,t.occurred_on::text from finance.transaction_history t where user_id=$1 and id=$2 and deleted_at is null for update",
              [userId, candidate.possible_ids[0]],
            )
          ).rows[0];
          if (!target) throw new CoreError("LEDGER_NOT_FOUND", 404);
          if (safeInteger(target.version) !== value.transactionVersion)
            throw new CoreError("LEDGER_VERSION_CONFLICT", 409);
          proposed = proposalFromTransaction(transaction(target));
        }
        transactionId = await insertNotificationLedger(
          c,
          userId,
          NotificationProposalSchema.parse(proposed),
        );
      }
      const result = await c.query(
        "update finance.notification_receipts set transaction_id=$3,status=$4 where user_id=$1 and event_id=$2 and status=$5 returning *",
        [
          userId,
          key,
          transactionId,
          value.action === "same" ? "linked" : "stored",
          candidate.state === "same" ? "linked" : "review",
        ],
      );
      if (result.rowCount !== 1)
        throw new CoreError("LEDGER_VERSION_CONFLICT", 409);
      await c.query(
        "update finance.notification_review_candidates set state=$3,proposed=null,possible_ids=$4 where user_id=$1 and id=$2",
        [userId, key, value.action, [transactionId]],
      );
      const r = result.rows[0];
      return {
        id: key,
        receipt: NotificationReceiptSchema.parse({
          eventId: key,
          transactionId: r.transaction_id,
          timeNeedsReview: r.time_needs_review,
          status: r.status,
        }),
      };
    });
  }
}
/** 연결 해제는 현재 원장값을 사용자가 확인한 뒤 복사하는 수동 정정이다. 원래 알림의 사본을 재생하지 않는다. */
function proposalFromTransaction(
  t: import("@account-book/contracts").Transaction,
) {
  return NotificationProposalSchema.parse({
    type: t.kind,
    amountKrw: t.amountKrw,
    counterpartyName: t.counterpartyName,
    accountId: t.accountId,
    accountResolution: t.accountId ? "matched" : "no_match",
    time: t.time,
  });
}
