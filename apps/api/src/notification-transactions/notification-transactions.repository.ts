import { createHash, timingSafeEqual } from "node:crypto";
import {
  BankPilotStartResultSchema,
  IdempotencyKeySchema,
  NotificationIngestionInputSchema,
  NotificationReceiptSchema,
  type BankPilotSource,
  type NotificationIngestionInput,
  type NotificationReceipt,
} from "@account-book/contracts";
import { CoreError, unavailable } from "../core/core-error.js";
import { input } from "../core/validation.js";
import { UserDatabase, type DbClient } from "../core/user-database.js";
import { resolveNotificationTime } from "./notification-time.js";
import { resolveSourceAccount } from "../source-mappings/source-mappings.repository.js";
import {
  accountHintKeys,
  cashMatchKey,
  matchNotification,
} from "./notification-matching.js";
import { enrichLinkedNotification, insertNotificationFee, insertNotificationLedger } from "./notification-ledger.js";
import { lockOwner } from "../ledger-relations/relation-input.js";
import { NotificationProposalSchema } from "@account-book/contracts";

type PilotIdentity = Readonly<{
  userId: string;
  sessionId: string;
}>;
type LivePilotPolicy = PilotIdentity & Readonly<{
  sourceApp: BankPilotSource;
  parserVersion: NotificationIngestionInput["parserVersion"];
  remaining: () => number;
}>;

/** @param row DB 최소 접수 행. @returns 금액/알림 원문이 없는 공개 결과. */
function receipt(row: Record<string, unknown>): NotificationReceipt {
  return NotificationReceiptSchema.parse({
    eventId: row.event_id,
    transactionId: row.transaction_id,
    timeNeedsReview: row.time_needs_review,
    ...(row.status && row.status !== "stored" ? { status: row.status } : {}),
  });
}

/** 원장과 접수 기록을 같은 transaction으로 저장한다. 다중 출처 유사 거래 판별과는 다른 요청 멱등성 경계다. */
export class NotificationTransactionsRepository {
  /** 기본적으로 접수를 막는다. 합성 시험 또는 제한된 개발 파일럿만 명시적으로 활성화한다. */
  public constructor(
    private readonly database: UserDatabase,
    private readonly enabled = false,
    private readonly policy?: LivePilotPolicy | PilotIdentity | Readonly<{
      userId: string;
      sourceApp: "com.android.shell";
      feeDatabase?: "account_book_core_test" | "account_book_consent_test" | undefined;
    }>,
  ) {}

  private pilotIdentity(userId: string, sessionId: string) {
    const policy = this.policy;
    if (!policy || !("sessionId" in policy) ||
        policy.userId !== userId || policy.sessionId !== sessionId)
      throw unavailable();
    return policy;
  }

  private configuredPilot(userId: string, sessionId: string) {
    const policy = this.pilotIdentity(userId, sessionId);
    if (!this.enabled || !("remaining" in policy)) throw unavailable();
    return policy;
  }

  private async requireOpenWindow(client: DbClient, pilot: LivePilotPolicy) {
    if (pilot.remaining() <= 0) throw unavailable();
    const window = await client.query(
      `select state from kb_pilot.window_state where user_id=$1 and session_id=$2
       and source_app=$3 and state='running' and ends_at>clock_timestamp() for update`,
      [pilot.userId, pilot.sessionId, pilot.sourceApp],
    );
    if (!window.rows.length || pilot.remaining() <= 0) throw unavailable();
  }

  public async startPilot(userId: string, sessionId: string, sourceApp: BankPilotSource) {
    const pilot = this.configuredPilot(userId, sessionId);
    if (pilot.sourceApp !== sourceApp || pilot.remaining() <= 0) throw unavailable();
    return this.database.run(userId, async (client) => {
      const result = await client.query(
        `update kb_pilot.window_state set state='running' where user_id=$1 and session_id=$2
         and source_app=$3 and state='ready' and ends_at>clock_timestamp()
         and not exists (select 1 from finance.notification_receipts where user_id=$1)
         returning floor(extract(epoch from ends_at-clock_timestamp())*1000)::int as remaining_ms`,
        [userId, sessionId, pilot.sourceApp],
      );
      const outcome = BankPilotStartResultSchema.safeParse({
        eligible: true,
        sourceApp: pilot.sourceApp,
        remainingMs: Math.min(pilot.remaining(), result.rows[0]?.remaining_ms ?? 0),
      });
      if (!outcome.success) throw unavailable();
      return outcome.data;
    });
  }

  public async closePilot(userId: string, sessionId: string) {
    this.pilotIdentity(userId, sessionId);
    return this.database.run(userId, async (client) => {
      // Revocation must still close the same user's window if the operator changes the source.
      // Uses the same row lock held until a prior create commits or rolls back.
      await client.query(
        "update kb_pilot.window_state set state='closed' where user_id=$1 and session_id=$2 and state<>'closed'",
        [userId, sessionId],
      );
      return { closed: true as const };
    });
  }

  /** No notification text is supplied. Only the explicitly armed mobile session may read. */
  public async pilotEligibility(userId: string, sessionId: string) {
    const pilot = this.configuredPilot(userId, sessionId);
    if (pilot.remaining() <= 0) throw unavailable();
    return this.database.run(userId, async (client) => {
      await this.requireOpenWindow(client, pilot);
      const prior = await client.query(
        "select 1 from finance.notification_receipts where user_id=$1 limit 1",
        [userId],
      );
      if (prior.rows.length || pilot.remaining() <= 0) throw unavailable();
      return { eligible: true as const, sourceApp: pilot.sourceApp };
    });
  }

  /** @param userId 인증 회원. @param sessionId 인증 Android 세션. @param eventId 조회할 접수 UUID. 수집 중지 뒤에도 소유자 결과 확인은 가능하다. */
  public async get(
    userId: string,
    sessionId: string,
    eventId: string,
  ): Promise<NotificationReceipt> {
    if (!this.enabled || (this.policy && this.policy.userId !== userId))
      throw unavailable();
    const pilot = this.policy && "sessionId" in this.policy
      ? this.configuredPilot(userId, sessionId)
      : undefined;
    const key = input(IdempotencyKeySchema, eventId).toLowerCase();
    return this.database.run(userId, async (client) => {
      try {
        await client.query("select * from app_private.collector_status($1)", [
          sessionId,
        ]);
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "28000"
        )
          throw new CoreError("AUTH_SESSION_EXPIRED", 401);
        throw error;
      }
      const result = await client.query(
        `select event_id,transaction_id,time_needs_review,status from finance.notification_receipts
         where user_id=$1 and event_id=$2${pilot ? " and source_app=$3 and collector_session=$4" : ""}`,
        pilot ? [userId, key, pilot.sourceApp, pilot.sessionId] : [userId, key],
      );
      if (!result.rows[0]) throw new CoreError("LEDGER_NOT_FOUND", 404);
      return receipt(result.rows[0]);
    });
  }

  /**
   * @param userId 인증 sub. @param sessionId 인증 sid. @param raw 정규화된 단일 알림(본문 신원은 받지 않음).
   * @returns 동일 접수의 원래 거래 ID. 수정/삭제 이후에도 기존 거래 내용을 덮어쓰지 않는다.
   */
  public async create(
    userId: string,
    sessionId: string,
    raw: NotificationIngestionInput,
  ): Promise<NotificationReceipt> {
    const policy = this.policy;
    if (
      !this.enabled ||
      (policy && (policy.userId !== userId || !("sourceApp" in policy) || policy.sourceApp !== raw.sourceApp))
    )
      throw unavailable();
    const pilot = policy && "sessionId" in policy
      ? this.configuredPilot(userId, sessionId)
      : undefined;
    // Prior one-shot consent does not cover newly classified payments.
    if (pilot && (pilot.parserVersion !== raw.parserVersion ||
      raw.paymentInstrument !== undefined || pilot.remaining() <= 0))
      throw unavailable();
    const feeDatabase = policy && "feeDatabase" in policy ? policy.feeDatabase : undefined;
    if (raw.feeKrw !== undefined && feeDatabase === undefined) throw unavailable();
    const value = input(NotificationIngestionInputSchema, raw),
      eventId = value.eventId.toLowerCase();
    // 동의/기기 버전은 현재 권한이다. 재동의한 정상 재조회에서 의미 fingerprint를 바꾸지 않는다.
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          sourceApp: value.sourceApp,
          parserVersion: value.parserVersion,
          type: value.type,
          amountKrw: value.amountKrw,
          ...(value.feeKrw !== undefined ? { feeKrw: value.feeKrw } : {}),
          counterpartyName: value.counterpartyName,
          receivedAt: value.receivedAt,
          transactionTime: value.transactionTime ?? null,
          ...(value.accountSuffix !== undefined
            ? { accountSuffix: value.accountSuffix }
            : {}),
          ...(value.arrival ? { arrival: value.arrival } : {}),
          ...(value.paymentInstrument ? { paymentInstrument: value.paymentInstrument } : {}),
        }),
      )
      .digest();
    return this.database.runCollector(
      userId,
      sessionId,
      value.collectorVersion,
      value.consentVersion,
      async (client) => {
        if (value.feeKrw !== undefined) {
          const actual = await client.query<{ allowed: boolean }>(
            `select current_database()=$1 and inet_server_addr()='127.0.0.1'::inet
              and exists (
                select 1 from app_private.synthetic_notification_fee_fixture
                where singleton and database_name=current_database() and purpose='notification-fee-disposable-v1'
              ) as allowed`,
            [feeDatabase],
          );
          if (actual.rows[0]?.allowed !== true) throw unavailable();
        }
        await client.query(
          "select pg_advisory_xact_lock(hashtextextended($1,0))",
          [`${userId}:notification-ingestion`],
        );
        await this.checkAuthority(client, sessionId, value);
        if (pilot) await this.requireOpenWindow(client, pilot);
        const old = await client.query(
          "select * from finance.notification_receipts where user_id=$1 and event_id=$2",
          [userId, eventId],
        );
        if (old.rows[0]) {
          const digest: unknown = old.rows[0].request_fingerprint;
          if (!Buffer.isBuffer(digest) || digest.length !== 32)
            throw unavailable();
          if (!timingSafeEqual(digest, fingerprint))
            throw new CoreError("LEDGER_IDEMPOTENCY_CONFLICT", 409);
          return receipt(old.rows[0]);
        }
        // The live pilot uses a fresh, disposable user per trial. The user lock above
        // serializes distinct IDs; after closure only receipt GET can recover a lost response.
        if (pilot) {
          const prior = await client.query("select 1 from finance.notification_receipts where user_id=$1 limit 1", [userId]);
          if (prior.rows.length !== 0) throw unavailable();
        }
        const identifiedKbDebit = value.sourceApp === "com.kbstar.kbbank" &&
          value.parserVersion === "kb-v1" && value.paymentInstrument === "kb-check-card";
        // The same owner lock precedes mapping, manual edits and relation changes.
        if (identifiedKbDebit) await lockOwner(client, userId);
        const time = await resolveNotificationTime(client, userId, value);
        const account = await resolveSourceAccount(
          client,
          userId,
          value.sourceApp,
          value.parserVersion,
          value.accountSuffix ?? null,
        );
        const proposal = NotificationProposalSchema.parse({
          type: value.type,
          amountKrw: value.amountKrw,
          counterpartyName: value.counterpartyName,
          accountId: account.accountId,
          accountResolution: account.reason,
          time,
        });
        const matchKey = cashMatchKey(value),
          match = await matchNotification(
            client,
            userId,
            sessionId,
            value,
            proposal,
            matchKey,
          );
        // 다른 잠금 대기 중 세션이 만료될 수 있으므로 실제 INSERT 직전에 다시 확인한다.
        await this.checkAuthority(client, sessionId, value);
        const status = match.automatic
          ? "linked"
          : match.possible.length || value.paymentInstrument === "unknown"
            ? "review"
            : "stored";
        const hints = accountHintKeys(userId, value.accountSuffix);
        const transactionId =
          match.automatic ??
          (status === "review"
            ? null
            : await insertNotificationLedger(
                client,
                userId,
                proposal,
                value.sourceApp,
              ));
        // A fee belongs only to a newly stored original, never to a matched or unresolved notification.
        const feeTransactionId = status === "stored" && transactionId && value.feeKrw !== undefined
          ? await insertNotificationFee(client, userId, transactionId, value.feeKrw)
          : null;
        if (feeTransactionId !== null) await this.checkAuthority(client, sessionId, value);
        const saved = await client.query(
          `insert into finance.notification_receipts
        (user_id,event_id,transaction_id,request_fingerprint,source_app,parser_version,received_at,time_needs_review,status,collector_session,match_key,evidence_at,account_id,run_id,elapsed_ms,hint3,hint4,payment_instrument${feeTransactionId === null ? "" : ",fee_transaction_id"})
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18${feeTransactionId === null ? "" : ",$19"}) returning *`,
          [
            userId,
            eventId,
            transactionId,
            fingerprint,
            value.sourceApp,
            value.parserVersion,
            value.receivedAt,
            time.source === "device_received",
            status,
            sessionId,
            matchKey,
            value.transactionTime?.occurredAt ?? null,
            account.accountId,
            value.arrival?.runId ?? null,
            value.arrival?.elapsedMs ?? null,
            hints.hint3,
            hints.hint4,
            value.paymentInstrument ?? null,
            ...(feeTransactionId === null ? [] : [feeTransactionId]),
          ],
        );
        if (status === "review")
          await client.query(
            "insert into finance.notification_review_candidates(user_id,id,collector_session,proposed,possible_ids) values($1,$2,$3,$4,$5)",
            [
              userId,
              eventId,
              sessionId,
              JSON.stringify(proposal),
              match.possible,
            ],
          );
        if (match.automatic) {
          // The linked receipt is present, but a completed review decision is not yet visible.
          // This lets the database distinguish this automatic update from a user's later edit.
          await enrichLinkedNotification(client, userId, match.automatic, time,
            identifiedKbDebit && account.reason === "matched" ? account.accountId : null);
        }
        if (status === "linked")
          await client.query(
            "insert into finance.notification_review_candidates(user_id,id,collector_session,proposed,possible_ids,state) values($1,$2,$3,null,$4,'same')",
            [userId, eventId, sessionId, [transactionId]],
          );
        // Seal the pilot under the existing row lock, atomically with the receipt.
        // If the deadline passed while saving, rollback the receipt and any ledger row.
        if (pilot) {
          if (pilot.remaining() <= 0) throw unavailable();
          const closed = await client.query(
            `update kb_pilot.window_state set state='closed'
             where user_id=$1 and session_id=$2 and source_app=$3
               and state='running' and ends_at>clock_timestamp()`,
            [pilot.userId, pilot.sessionId, pilot.sourceApp],
          );
          if (closed.rowCount !== 1 || pilot.remaining() <= 0) throw unavailable();
        }
        return receipt(saved.rows[0]);
      },
    );
  }

  /** @param client 같은 transaction. @param sid 인증 세션. @param value 현재 권한 세대. 잠금을 유지하며 시각 만료까지 재평가한다. */
  private async checkAuthority(
    client: DbClient,
    sid: string,
    value: NotificationIngestionInput,
  ) {
    const result = await client.query(
      "select app_private.lock_notification_collector($1,$2,$3) as allowed",
      [sid, value.collectorVersion, value.consentVersion],
    );
    if (result.rows[0]?.allowed !== true)
      throw new CoreError("AUTH_SESSION_EXPIRED", 401);
  }
}
