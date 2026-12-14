import {
  bigint,
  foreignKey,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { appLedger } from "./ledger-shared.js";
import { notificationReceipts } from "./notification-receipts.js";
/** 미확정 후보의 최소 추출값. 확정/철회 후 proposed는 NULL로 정리한다. */
export const notificationReviewCandidates = appLedger
  .table(
    "notification_review_candidates",
    {
      userId: uuid("user_id").notNull(),
      id: uuid("id").notNull(),
      collectorSession: uuid("collector_session").notNull(),
      proposed: jsonb("proposed"),
      possibleIds: uuid("possible_ids").array().notNull(),
      version: bigint("version", { mode: "bigint" }).notNull().default(1n),
      state: text("state").notNull().default("pending"),
      createdAt: timestamp("created_at", { withTimezone: true })
        .notNull()
        .defaultNow(),
    },
    (t) => [
      primaryKey({ columns: [t.userId, t.id] }),
      foreignKey({
        columns: [t.userId, t.id],
        foreignColumns: [
          notificationReceipts.userId,
          notificationReceipts.eventId,
        ],
      }),
    ],
  )
  .enableRLS();
