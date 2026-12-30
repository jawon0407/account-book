import {
  BankPilotSourceSchema,
  LedgerIdSchema,
  type BankPilotSource,
  type NotificationIngestionInput,
} from "@account-book/contracts";
import type { UserDatabase } from "../core/user-database.js";
import { NotificationTransactionsRepository } from "./notification-transactions.repository.js";

const bankParsers = {
  "com.kbstar.kbbank": "kb-v1",
  "com.kakaobank.channel": "kakao-v1",
  "viva.republica.toss": "toss-v1",
} as const satisfies Record<BankPilotSource, NotificationIngestionInput["parserVersion"]>;

/** Fee trials may only target the disposable PostgreSQL fixtures. */
function localFeeDatabase(environment: NodeJS.ProcessEnv) {
  if (environment.API_HOST !== "127.0.0.1" || !environment.API_DATABASE_URL) return undefined;
  try {
    const raw = environment.API_DATABASE_URL;
    const url = new URL(raw);
    if (
      url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" ||
      url.port !== "5432" || !url.username || !url.password ||
      url.href !== raw || raw.includes("?") || raw.includes("#")
    ) return undefined;
    if (url.pathname === "/account_book_core_test") return "account_book_core_test";
    if (url.pathname === "/account_book_consent_test") return "account_book_consent_test";
  } catch {
    // A malformed target cannot enable fee trials.
  }
  return undefined;
}

/** 개발 환경·명시적 모드·지정 회원을 모두 요구한다. 운영은 차단하고 실제 출처 시험은 별도 live-pilot만 허용한다. */
export function syntheticNotificationRepository(
  database: UserDatabase,
  environment: NodeJS.ProcessEnv,
) {
  // A pilot is never enabled by a general boolean or a production environment.
  // OS package IDs and parser families must both match; messages are not yet supported.
  const pilot = LedgerIdSchema.safeParse(environment.NOTIFICATION_PILOT_USER_ID);
  const source = BankPilotSourceSchema.safeParse(environment.NOTIFICATION_PILOT_SOURCE);
  const session = LedgerIdSchema.safeParse(environment.NOTIFICATION_PILOT_SESSION_ID);
  const until = Date.parse(environment.NOTIFICATION_PILOT_UNTIL ?? "");
  const remaining = until - Date.now();
  const cutoff = performance.now() + remaining;
  if (
    environment.NODE_ENV === "development" &&
    environment.NOTIFICATION_INGESTION_MODE === "live-pilot" &&
    pilot.success && session.success
  ) {
    const identity = {
      userId: pilot.data.toLowerCase(),
      sessionId: session.data.toLowerCase(),
    };
    // Invalid configuration blocks reads/writes but must not prevent the same session from stopping.
    if (!source.success || !(remaining > 0 && remaining <= 600_000))
      return new NotificationTransactionsRepository(database, false, identity);
    return new NotificationTransactionsRepository(database, true, {
      ...identity,
      sourceApp: source.data,
      parserVersion: bankParsers[source.data],
      remaining: () => Math.floor(Math.min(until - Date.now(), cutoff - performance.now())),
    });
  }
  const user = LedgerIdSchema.safeParse(environment.NOTIFICATION_TEST_USER_ID);
  if (
    environment.NODE_ENV !== "development" ||
    environment.NOTIFICATION_INGESTION_MODE !== "synthetic" ||
    !user.success
  )
    return new NotificationTransactionsRepository(database);
  return new NotificationTransactionsRepository(database, true, {
    userId: user.data.toLowerCase(),
    sourceApp: "com.android.shell",
    feeDatabase: localFeeDatabase(environment),
  });
}
