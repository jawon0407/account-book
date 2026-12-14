import {
  ProfileSchema,
  ClassificationRuleSaveSchema,
  ClassificationRuleSchema,
  ClassificationRuleListSchema,
  ClassificationPreviewInputSchema,
  ClassificationPreviewSchema,
  LegacyUpdateProfileInputSchema,
  AccountSchema,
  AccountListResponseSchema,
  CreateAccountInputSchema,
  UpdateAccountInputSchema,
  ArchiveAccountInputSchema,
  CategorySchema,
  CategoryListResponseSchema,
  CreateCategoryInputSchema,
  UpdateCategoryInputSchema,
  ArchiveCategoryInputSchema,
  LedgerIdSchema,
  SourceMappingSchema,
  SourceMappingSaveSchema,
  SourceMappingListSchema,
  NotificationReviewListSchema,
  ResolveNotificationReviewSchema,
  NotificationReviewResultSchema,
  NotificationReviewQuerySchema,
  CollectorChangeInputSchema,
  CollectorStateSchema,
  NotificationConsentChangeInputSchema,
  NotificationConsentStateSchema,
  BankPilotEligibilitySchema,
  BankPilotStartInputSchema,
  BankPilotStartResultSchema,
  NotificationIngestionInputSchema,
  NotificationReceiptSchema,
  IdempotencyKeySchema,
  TransactionSchema,
  TransactionListResponseSchema,
  CreateTransactionInputSchema,
  UpdateTransactionInputSchema,
  DeleteTransactionInputSchema,
  TransactionTombstoneSchema,
  LedgerSummaryQuerySchema,
  RelationListQuerySchema,
  TrashListQuerySchema,
} from "@account-book/contracts";
import type { DelegatedScope } from "@account-book/contracts/internal-api";
import { z } from "zod";
import { CoreBoundaryError } from "./http-boundary.js";
import { transactionTarget } from "./transaction-target.js";
import { financialOperations } from "./financial-operations.js";

export type Operation = Readonly<{
  method: "GET" | "POST" | "PATCH" | "DELETE";
  scope: DelegatedScope;
  path:
    | "/v1/profile"
    | "/v1/accounts"
    | "/v1/categories"
    | "/v1/transactions"
    | "/v1/collector"
    | "/v1/collector/consent"
    | "/v1/notification-transactions"
    | "/v1/notification-transactions/pilot"
    | "/v1/source-mappings"
    | "/v1/notification-reviews"
    | "/v1/classification-rules"
    | "/v1/classification-rules/preview"
    | "/v1/ledger-summary"
    | "/v1/transfer-links"
    | "/v1/purchase-groups"
    | "/v1/transaction-trash"
    | "/v1/transaction-trash/preview";
  suffix?: "/opening-balance" | "/restore";
  bodyBytes?: 131072;
  androidOnly?: true;
  item?: true;
  archive?: true;
  list?: true;
  input?: z.ZodType;
  output: z.ZodType;
  status: 200 | 201;
}>;

/** 코드가 선택하는 닫힌 작업 표. 브라우저는 내부 주소·scope·응답 계약을 지정할 수 없다. */
const operations = {
  ...financialOperations,
  classificationRulesList: {
    method: "GET",
    scope: "category:read",
    path: "/v1/classification-rules",
    output: ClassificationRuleListSchema,
    status: 200,
  },
  classificationRulesSave: {
    method: "PATCH",
    scope: "category:write",
    path: "/v1/classification-rules",
    input: ClassificationRuleSaveSchema,
    output: ClassificationRuleSchema,
    status: 200,
  },
  classificationRulesPreview: {
    method: "POST",
    scope: "transaction:read",
    path: "/v1/classification-rules/preview",
    input: ClassificationPreviewInputSchema,
    output: ClassificationPreviewSchema,
    status: 200,
  },
  notificationReviewsList: {
    method: "GET",
    scope: "transaction:read",
    path: "/v1/notification-reviews",
    output: NotificationReviewListSchema,
    status: 200,
  },
  notificationReviewsResolve: {
    method: "PATCH",
    scope: "transaction:write",
    path: "/v1/notification-reviews",
    item: true,
    input: ResolveNotificationReviewSchema,
    output: NotificationReviewResultSchema,
    status: 200,
  },
  sourceMappingsList: {
    method: "GET",
    scope: "account:read",
    path: "/v1/source-mappings",
    output: SourceMappingListSchema,
    status: 200,
  },
  sourceMappingsSave: {
    method: "PATCH",
    scope: "account:write",
    path: "/v1/source-mappings",
    input: SourceMappingSaveSchema,
    output: SourceMappingSchema,
    status: 200,
  },
  notificationsCreate: {
    method: "POST",
    scope: "notification:write",
    path: "/v1/notification-transactions",
    androidOnly: true,
    // The API enforces the explicit synthetic/pilot user and source allowlist.
    input: NotificationIngestionInputSchema,
    output: NotificationReceiptSchema,
    status: 201,
  },
  pilotEligibility: {
    method: "GET",
    scope: "notification:read",
    path: "/v1/notification-transactions/pilot",
    androidOnly: true,
    output: BankPilotEligibilitySchema,
    status: 200,
  },
  pilotStart: {
    method: "POST",
    scope: "notification:write",
    path: "/v1/notification-transactions/pilot",
    androidOnly: true,
    input: BankPilotStartInputSchema,
    output: BankPilotStartResultSchema,
    status: 201,
  },
  pilotStop: {
    method:"DELETE", scope:"notification:write", path:"/v1/notification-transactions/pilot",
    androidOnly:true, input:z.object({}).strict(), output:z.object({closed:z.literal(true)}).strict(), status:200,
  },
  notificationsGet: {
    method: "GET",
    scope: "notification:read",
    path: "/v1/notification-transactions",
    androidOnly: true,
    item: true,
    output: NotificationReceiptSchema,
    status: 200,
  },
  consentGet: {
    method: "GET",
    scope: "collector:read",
    path: "/v1/collector/consent",
    androidOnly: true,
    output: NotificationConsentStateSchema,
    status: 200,
  },
  consentChange: {
    method: "PATCH",
    scope: "collector:write",
    path: "/v1/collector/consent",
    androidOnly: true,
    input: NotificationConsentChangeInputSchema,
    output: NotificationConsentStateSchema,
    status: 200,
  },
  collectorGet: {
    method: "GET",
    scope: "collector:read",
    path: "/v1/collector",
    androidOnly: true,
    output: CollectorStateSchema,
    status: 200,
  },
  collectorChange: {
    method: "PATCH",
    scope: "collector:write",
    path: "/v1/collector",
    androidOnly: true,
    input: CollectorChangeInputSchema,
    output: CollectorStateSchema,
    status: 200,
  },
  transactionsUpdate: {
    method: "PATCH",
    scope: "transaction:write",
    path: "/v1/transactions",
    item: true,
    input: UpdateTransactionInputSchema,
    output: TransactionSchema,
    status: 200,
  },
  transactionsDelete: {
    method: "DELETE",
    scope: "transaction:write",
    path: "/v1/transactions",
    item: true,
    input: DeleteTransactionInputSchema,
    output: TransactionTombstoneSchema,
    status: 200,
  },
  transactionsList: {
    method: "GET",
    scope: "transaction:read",
    path: "/v1/transactions",
    list: true,
    output: TransactionListResponseSchema,
    status: 200,
  },
  transactionsCreate: {
    method: "POST",
    scope: "transaction:write",
    path: "/v1/transactions",
    androidOnly: true,
    input: CreateTransactionInputSchema,
    output: TransactionSchema,
    status: 201,
  },
  profileGet: {
    method: "GET",
    scope: "profile:read",
    path: "/v1/profile",
    output: ProfileSchema,
    status: 200,
  },
  profileUpdate: {
    method: "PATCH",
    scope: "profile:write",
    path: "/v1/profile",
    input: LegacyUpdateProfileInputSchema,
    output: ProfileSchema,
    status: 200,
  },
  accountsList: {
    method: "GET",
    scope: "account:read",
    path: "/v1/accounts",
    list: true,
    output: AccountListResponseSchema,
    status: 200,
  },
  accountsCreate: {
    method: "POST",
    scope: "account:write",
    path: "/v1/accounts",
    input: CreateAccountInputSchema,
    output: AccountSchema,
    status: 201,
  },
  accountsUpdate: {
    method: "PATCH",
    scope: "account:write",
    path: "/v1/accounts",
    item: true,
    input: UpdateAccountInputSchema,
    output: AccountSchema,
    status: 200,
  },
  accountsArchive: {
    method: "POST",
    scope: "account:write",
    path: "/v1/accounts",
    item: true,
    archive: true,
    input: ArchiveAccountInputSchema,
    output: AccountSchema,
    status: 200,
  },
  categoriesList: {
    method: "GET",
    scope: "category:read",
    path: "/v1/categories",
    list: true,
    output: CategoryListResponseSchema,
    status: 200,
  },
  categoriesCreate: {
    method: "POST",
    scope: "category:write",
    path: "/v1/categories",
    input: CreateCategoryInputSchema,
    output: CategorySchema,
    status: 201,
  },
  categoriesUpdate: {
    method: "PATCH",
    scope: "category:write",
    path: "/v1/categories",
    item: true,
    input: UpdateCategoryInputSchema,
    output: CategorySchema,
    status: 200,
  },
  categoriesArchive: {
    method: "POST",
    scope: "category:write",
    path: "/v1/categories",
    item: true,
    archive: true,
    input: ArchiveCategoryInputSchema,
    output: CategorySchema,
    status: 200,
  },
} as const satisfies Record<string, Operation>;

export type CoreOperation = keyof typeof operations;

/** @param name 라우트 파일에 고정한 작업명. @returns 상속 프로퍼티를 제외한 허용 작업만 반환한다. */
export function operationFor(name: string): Operation {
  if (!Object.hasOwn(operations, name))
    throw new CoreBoundaryError("LEDGER_VALIDATION_FAILED", 400);
  return operations[name as CoreOperation];
}

/** @param operation 선택된 고정 작업. @returns 해당 도메인의 입력 거부 오류. */
export function invalidInput(operation: Operation): CoreBoundaryError {
  if (
    operation.path === "/v1/collector" ||
    operation.path === "/v1/collector/consent"
  )
    return new CoreBoundaryError("COLLECTOR_VALIDATION_FAILED", 400);
  return new CoreBoundaryError(
    operation.path === "/v1/profile"
      ? "PROFILE_VALIDATION_FAILED"
      : "LEDGER_VALIDATION_FAILED",
    400,
  );
}

/**
 * UUID/쿼리만 검증하여 고정 내부 경로에 붙인다. 알 수 없는·중복 query와 우회 경로는 거부한다.
 * @param operation 코드가 선택한 작업. @param url 브라우저 요청 URL. @param parameters Next 경로 매개변수.
 */
export function targetFor(
  operation: Operation,
  url: URL,
  parameters: Readonly<Record<string, string>>,
  prefix: "/api/" | "/api/native/" = "/api/",
): `/${string}` {
  let target: `/${string}` = operation.path;
  if (Object.keys(parameters).length !== (operation.item ? 1 : 0))
    throw invalidInput(operation);
  if (operation.item) {
    const parsed = (
      operation.path === "/v1/notification-transactions"
        ? IdempotencyKeySchema
        : LedgerIdSchema
    ).safeParse(parameters.id);
    if (!parsed.success) throw invalidInput(operation);
    target = `${target}/${parsed.data}${operation.archive ? "/archive" : (operation.suffix ?? "")}`;
  }
  const browserPath =
    operation.path.replace(/^\/v1\//u, prefix) +
    (operation.item
      ? `/${parameters.id}${operation.archive ? "/archive" : (operation.suffix ?? "")}`
      : "");
  if (url.pathname !== browserPath) throw invalidInput(operation);
  if (operation.list && ["/v1/transfer-links", "/v1/purchase-groups", "/v1/transaction-trash"].includes(operation.path)) {
    const entries = [...url.searchParams.entries()];
    if (new Set(entries.map(([key]) => key)).size !== entries.length) throw invalidInput(operation);
    const schema = operation.path === "/v1/transaction-trash" ? TrashListQuerySchema : RelationListQuerySchema;
    const parsed = schema.safeParse(Object.fromEntries(entries));
    if (!parsed.success) throw invalidInput(operation);
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(parsed.data)) if (value !== undefined) query.set(key, String(value));
    return query.size ? `${target}?${query}` : target;
  }
  if (operation.path === "/v1/ledger-summary") {
    const entries = [...url.searchParams.entries()];
    if (new Set(entries.map(([key]) => key)).size !== entries.length)
      throw invalidInput(operation);
    const values: Record<string, unknown> = Object.fromEntries(entries);
    for (const key of ["accountIds", "categoryIds"])
      if (typeof values[key] === "string") values[key] = values[key].split(",");
    const parsed = LedgerSummaryQuerySchema.safeParse(values);
    if (!parsed.success) throw invalidInput(operation);
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(parsed.data))
      if (value !== undefined)
        query.set(key, Array.isArray(value) ? value.join(",") : value);
    return `${target}?${query}`;
  }
  if (operation.path === "/v1/transactions" && operation.list)
    return transactionTarget(url.searchParams);
  if (operation.path === "/v1/notification-reviews" && !operation.item) {
    const entries = [...url.searchParams.entries()];
    if (new Set(entries.map(([key]) => key)).size !== entries.length)
      throw invalidInput(operation);
    const parsed = NotificationReviewQuerySchema.safeParse(
      Object.fromEntries(entries),
    );
    if (!parsed.success) throw invalidInput(operation);
    const query = new URLSearchParams({
      ...(parsed.data.state ? { state: parsed.data.state } : {}),
      ...(parsed.data.cursor ? { cursor: parsed.data.cursor } : {}),
    }).toString();
    return query ? `${target}?${query}` : target;
  }
  const query = [...url.searchParams.entries()];
  if (query.length > 0) {
    if (
      !operation.list ||
      query.length !== 1 ||
      query[0]![0] !== "includeArchived" ||
      !["true", "false"].includes(query[0]![1])
    )
      throw invalidInput(operation);
    target = `${target}?includeArchived=${query[0]![1]}`;
  }
  return target;
}
