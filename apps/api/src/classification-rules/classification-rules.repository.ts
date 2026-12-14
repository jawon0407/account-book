import {
  ClassificationRuleSchema,
  ClassificationRuleSaveSchema,
  ClassificationPreviewInputSchema,
  MAX_CLASSIFICATION_RULES,
  type ClassificationRuleSave,
} from "@account-book/contracts";
import { CoreError } from "../core/core-error.js";
import { isoTimestamp, safeInteger } from "../core/serialization.js";
import { input } from "../core/validation.js";
import { UserDatabase, type DbClient } from "../core/user-database.js";
import { transaction } from "../transactions/transaction-mapping.js";
import {
  classify,
  type ClassificationSample,
} from "./classification-matcher.js";
/** 과다한 규칙을 조용히 잘라서 다른 분류 결과를 만들지 않는다. */
function boundedRules(rows: Record<string, unknown>[]) {
  if (rows.length > MAX_CLASSIFICATION_RULES)
    throw new CoreError("LEDGER_SERVICE_UNAVAILABLE", 503, true);
  return rows.map(rule);
}
function rule(row: Record<string, unknown>) {
  return ClassificationRuleSchema.parse({
    id: row.id,
    name: row.name,
    kind: row.kind,
    enabled: row.enabled,
    categoryId: row.category_id,
    accountId: row.account_id,
    sourceApp: row.source_app,
    counterparties: row.counterparties,
    minAmount: row.min_amount === null ? null : safeInteger(row.min_amount),
    maxAmount: row.max_amount === null ? null : safeInteger(row.max_amount),
    weekdays: row.weekdays,
    startTime: row.start_time,
    endTime: row.end_time,
    version: safeInteger(row.version),
    updatedAt: isoTimestamp(row.updated_at),
  });
}
export async function activeRules(client: DbClient, userId: string) {
  return boundedRules(
    (
      await client.query(
        `select r.* from finance.classification_rules r join finance.transaction_categories c on c.id=r.category_id and c.user_id=r.user_id and c.kind=r.kind where r.user_id=$1 and r.enabled and c.archived_at is null order by r.id limit $2`,
        [userId, MAX_CLASSIFICATION_RULES + 1],
      )
    ).rows,
  );
}
/** 새 알림 거래에만 호출한다. 결과는 규칙 ID·버전과 함께 삽입되고 기존 거래 재분류는 하지 않는다. */
export async function resolveClassification(
  client: DbClient,
  userId: string,
  value: ClassificationSample,
) {
  const rules = await activeRules(client, userId),
    result = classify(rules, value);
  if (!result.categoryId) return null;
  const category = await client.query(
    "select id from finance.transaction_categories where user_id=$1 and id=$2 and kind=$3 and archived_at is null for share",
    [userId, result.categoryId, value.kind],
  );
  if (!category.rowCount) return null;
  const chosen = rules.find((r) => r.id === result.matchedRuleIds[0])!;
  return {
    categoryId: result.categoryId,
    ruleId: chosen.id,
    ruleVersion: chosen.version,
  };
}
export class ClassificationRulesRepository {
  constructor(private readonly database: UserDatabase) {}
  list(userId: string) {
    return this.database.run(userId, async (client) => ({
      items: boundedRules(
        (
          await client.query(
            "select * from finance.classification_rules where user_id=$1 order by id limit $2",
            [userId, MAX_CLASSIFICATION_RULES + 1],
          )
        ).rows,
      ),
    }));
  }
  save(userId: string, raw: ClassificationRuleSave) {
    const value = input(ClassificationRuleSaveSchema, raw);
    return this.database.run(userId, async (client) => {
      // 접수/수정과 사용자→계좌→분류→규칙 잠금 순서를 맞춘다.
      await client.query(
        'select user_id from "user".users where user_id=$1 for update',
        [userId],
      );
      if (value.accountId) {
        const a = (
          await client.query(
            "select archived_at from finance.accounts where user_id=$1 and id=$2 for share",
            [userId, value.accountId],
          )
        ).rows[0];
        if (!a) throw new CoreError("LEDGER_NOT_FOUND", 404);
        if (value.enabled && a.archived_at !== null)
          throw new CoreError("LEDGER_ACCOUNT_UNAVAILABLE", 409);
      }
      const c = (
        await client.query(
          "select archived_at from finance.transaction_categories where user_id=$1 and id=$2 and kind=$3 for share",
          [userId, value.categoryId, value.kind],
        )
      ).rows[0];
      if (!c) throw new CoreError("LEDGER_NOT_FOUND", 404);
      if (value.enabled && c.archived_at !== null)
        throw new CoreError("LEDGER_CATEGORY_UNAVAILABLE", 409);
      const old = (
        await client.query(
          "select version from finance.classification_rules where user_id=$1 and id=$2 for update",
          [userId, value.id],
        )
      ).rows[0];
      if ((old ? safeInteger(old.version) : 0) !== value.expectedVersion)
        throw new CoreError("LEDGER_VERSION_CONFLICT", 409);
      if (
        !old &&
        (
          await client.query(
            "select 1 from finance.classification_rules where user_id=$1 offset $2 limit 1",
            [userId, MAX_CLASSIFICATION_RULES - 1],
          )
        ).rowCount
      )
        throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
      return rule(
        (
          await client.query(
            `insert into finance.classification_rules(user_id,id,name,enabled,kind,category_id,account_id,source_app,counterparties,min_amount,max_amount,weekdays,start_time,end_time)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) on conflict(user_id,id) do update set name=excluded.name,enabled=excluded.enabled,kind=excluded.kind,category_id=excluded.category_id,account_id=excluded.account_id,source_app=excluded.source_app,counterparties=excluded.counterparties,min_amount=excluded.min_amount,max_amount=excluded.max_amount,weekdays=excluded.weekdays,start_time=excluded.start_time,end_time=excluded.end_time returning *`,
            [
              userId,
              value.id,
              value.name,
              value.enabled,
              value.kind,
              value.categoryId,
              value.accountId,
              value.sourceApp,
              value.counterparties,
              value.minAmount,
              value.maxAmount,
              value.weekdays,
              value.startTime,
              value.endTime,
            ],
          )
        ).rows[0],
      );
    });
  }
  /** 저장 전 미리보기: 선택한 본인 거래를 읽어 규칙 집합으로 계산할 뿐 원장/규칙은 변경하지 않는다. */
  preview(userId: string, raw: unknown) {
    const value = input(ClassificationPreviewInputSchema, raw);
    return this.database.run(userId, async (client) => {
      const row = (
        await client.query(
          "select *,occurred_on::text as occurred_on from finance.transaction_history where user_id=$1 and id=$2 and deleted_at is null and kind in ('income','expense')",
          [userId, value.transactionId],
        )
      ).rows[0];
      if (!row) throw new CoreError("LEDGER_NOT_FOUND", 404);
      const c = await client.query(
        "select 1 from finance.transaction_categories where user_id=$1 and id=$2 and kind=$3 and archived_at is null",
        [userId, value.rule.categoryId, value.rule.kind],
      );
      if (!c.rowCount)
        return {
          categoryId: null,
          matchedRuleIds: [],
          outcome: "inactive_category" as const,
        };
      const t = transaction(row),
        sources = (
          await client.query(
            "select distinct source_app from finance.notification_receipts where user_id=$1 and transaction_id=$2",
            [userId, t.id],
          )
        ).rows;
      const sourceApp =
        sources.length === 1 ? (sources[0]!.source_app as string) : null;
      const rules = (await activeRules(client, userId)).filter(
        (r) => r.id !== value.rule.id,
      );
      const { expectedVersion, ...draft } = value.rule;
      rules.push({
        ...draft,
        version: Math.max(1, expectedVersion),
        updatedAt: new Date().toISOString(),
      });
      return classify(rules, {
        kind: t.kind,
        amountKrw: t.amountKrw,
        counterpartyName: t.counterpartyName,
        accountId: t.accountId,
        sourceApp,
        time: t.time,
      });
    });
  }
}
