import { z } from "zod";
import { NativeFinancialClient } from "./native-financial-client";
import {
  ClassificationRuleListSchema,
  ClassificationRuleSaveSchema,
  ClassificationRuleSchema,
  ClassificationPreviewInputSchema,
  ClassificationPreviewSchema,
  type ClassificationRuleSave,
} from "@account-book/contracts";
import {
  AccountListResponseSchema,
  CategoryListResponseSchema,
  CreateTransactionInputSchema,
  ProfileSchema,
  TransactionSchema,
  UpdateProfileV2InputSchema,
  UpdateTransactionInputSchema,
  LedgerIdSchema,
  type CreateTransactionInput,
  type UpdateProfileInput,
  type UpdateTransactionInput,
  AccountSchema,
  CategorySchema,
  CreateAccountInputSchema,
  UpdateAccountInputSchema,
  ArchiveAccountInputSchema,
  CreateCategoryInputSchema,
  UpdateCategoryInputSchema,
  ArchiveCategoryInputSchema,
  type CreateAccountInput,
  type UpdateAccountInput,
  type ArchiveAccountInput,
  type CreateCategoryInput,
  type UpdateCategoryInput,
  type ArchiveCategoryInput,
} from "@account-book/contracts";
import { ClientError } from "./client-error";
import {
  NotificationReviewListSchema,
  NotificationReviewResultSchema,
  ResolveNotificationReviewSchema,
  type ResolveNotificationReview,
} from "@account-book/contracts";
import {
  SourceMappingListSchema,
  SourceMappingSaveSchema,
  SourceMappingSchema,
  type SourceMappingSave,
} from "@account-book/contracts";

/** NativeClient가 제공하는 제한된 전송 함수. UI에는 이 함수나 토큰을 전달하지 않는다. */
type LedgerRequest = <T>(
  path: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  schema: z.ZodType<T>,
  token: string,
  body?: unknown,
) => Promise<T>;

/** 프로필·장부 작업만 정의한다. 인증/시간 제한/응답 크기 경계는 NativeClient가 공유한다. */
export class NativeLedgerClient {
  /** @param request 고정 origin의 native HTTP 경계. 임의 URL 요청 기능을 공개하지 않는다. */
  public readonly financial: NativeFinancialClient;
  public constructor(private readonly request: LedgerRequest) { this.financial=new NativeFinancialClient(request); }
  public classificationRules(token: string) {
    return this.request(
      "classification-rules",
      "GET",
      ClassificationRuleListSchema,
      token,
    );
  }
  public saveClassificationRule(token: string, value: ClassificationRuleSave) {
    return this.referenceWrite(
      "classification-rules",
      "PATCH",
      token,
      value,
      ClassificationRuleSaveSchema,
      ClassificationRuleSchema,
      value.id,
    );
  }
  public previewClassificationRule(
    token: string,
    rule: ClassificationRuleSave,
    transactionId: string,
  ) {
    const value = ClassificationPreviewInputSchema.safeParse({
      rule,
      transactionId,
    });
    if (!value.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.request(
      "classification-rules/preview",
      "POST",
      ClassificationPreviewSchema,
      token,
      value.data,
    );
  }
  public notificationReviews(
    token: string,
    state: "pending" | "same" = "pending",
    cursor?: string,
  ) {
    const query = new URLSearchParams({
      state,
      ...(cursor ? { cursor: this.referenceId(cursor) } : {}),
    });
    return this.request(
      `notification-reviews?${query}`,
      "GET",
      NotificationReviewListSchema,
      token,
    );
  }
  public resolveNotificationReview(
    token: string,
    id: string,
    value: ResolveNotificationReview,
  ) {
    return this.referenceWrite(
      `notification-reviews/${this.referenceId(id)}`,
      "PATCH",
      token,
      value,
      ResolveNotificationReviewSchema,
      NotificationReviewResultSchema,
      id,
    );
  }
  public sourceMappings(token: string) {
    return this.request(
      "source-mappings",
      "GET",
      SourceMappingListSchema,
      token,
    );
  }
  public saveSourceMapping(token: string, value: SourceMappingSave) {
    return this.referenceWrite(
      "source-mappings",
      "PATCH",
      token,
      value,
      SourceMappingSaveSchema,
      SourceMappingSchema,
      value.id,
    );
  }

  /** @param token 현재 인증 세션 @param id 수정할 거래 UUID @param input 조회 당시 버전과 변경 필드. 자동 재전송하지 않는다. */
  public async updateTransaction(
    token: string,
    id: string,
    input: UpdateTransactionInput,
  ) {
    const key = LedgerIdSchema.safeParse(id),
      parsed = UpdateTransactionInputSchema.safeParse(input);
    if (!key.success || !parsed.success)
      throw new ClientError("LEDGER_VALIDATION_FAILED");
    const row = await this.request(
      `transactions/${key.data}`,
      "PATCH",
      TransactionSchema,
      token,
      parsed.data,
    );
    if (row.id !== key.data) throw new ClientError("INVALID_RESPONSE");
    return row;
  }

  /** @param token 현재 앱 세션. 서버가 인증한 본인 프로필을 조회한다. */
  public profile(token: string) {
    return this.request("profile", "GET", ProfileSchema, token);
  }

  /** @param token 현재 세션. @param input 닉네임/거주 기준과 조회 당시 버전. */
  public async updateProfile(token: string, input: UpdateProfileInput) {
    const parsed = UpdateProfileV2InputSchema.safeParse(input);
    if (!parsed.success) throw new ClientError("PROFILE_VALIDATION_FAILED");
    return this.request("profile", "PATCH", ProfileSchema, token, parsed.data);
  }

  /** @param token 현재 세션. 신규 입력에 사용할 활성 계좌만 요청한다. */
  public accounts(token: string, includeArchived = false) {
    return this.request(
      includeArchived ? "accounts?includeArchived=true" : "accounts",
      "GET",
      AccountListResponseSchema,
      token,
    );
  }

  /** @param token 현재 세션. 신규 입력에 사용할 활성 카테고리만 요청한다. */
  public categories(token: string, includeArchived = false) {
    return this.request(
      includeArchived ? "categories?includeArchived=true" : "categories",
      "GET",
      CategoryListResponseSchema,
      token,
    );
  }

  /** @param token 현재 세션 @param input 이름/종류와 시도당 고정 키. 은행 연결을 수행하지 않는다. */
  public createAccount(token: string, input: CreateAccountInput) {
    return this.referenceWrite(
      "accounts",
      "POST",
      token,
      input,
      CreateAccountInputSchema,
      AccountSchema,
    );
  }
  /** @param id 본인 계좌 UUID @param input 변경할 이름과 조회 당시 버전. */
  public updateAccount(token: string, id: string, input: UpdateAccountInput) {
    return this.referenceWrite(
      `accounts/${this.referenceId(id)}`,
      "PATCH",
      token,
      input,
      UpdateAccountInputSchema,
      AccountSchema,
      id,
    );
  }
  /** @param id 보관할 계좌 @param input 기대 버전. 과거 거래는 삭제하지 않는다. */
  public archiveAccount(token: string, id: string, input: ArchiveAccountInput) {
    return this.referenceWrite(
      `accounts/${this.referenceId(id)}/archive`,
      "POST",
      token,
      input,
      ArchiveAccountInputSchema,
      AccountSchema,
      id,
    );
  }
  /** @param input 수입/지출 분류와 고정 생성 키. 생성만으로 자동분류 규칙을 만들지 않는다. */
  public createCategory(token: string, input: CreateCategoryInput) {
    return this.referenceWrite(
      "categories",
      "POST",
      token,
      input,
      CreateCategoryInputSchema,
      CategorySchema,
    );
  }
  /** @param id 본인 분류 @param input 이름/순서와 기대 버전. 종류는 변경할 수 없다. */
  public updateCategory(token: string, id: string, input: UpdateCategoryInput) {
    return this.referenceWrite(
      `categories/${this.referenceId(id)}`,
      "PATCH",
      token,
      input,
      UpdateCategoryInputSchema,
      CategorySchema,
      id,
    );
  }
  /** @param id 보관할 분류 @param input 기대 버전. 기존 거래의 분류 관계를 유지한다. */
  public archiveCategory(
    token: string,
    id: string,
    input: ArchiveCategoryInput,
  ) {
    return this.referenceWrite(
      `categories/${this.referenceId(id)}/archive`,
      "POST",
      token,
      input,
      ArchiveCategoryInputSchema,
      CategorySchema,
      id,
    );
  }
  /** 경로 조작이 가능한 문자열을 HTTP 경계 전에 거부한다. */
  private referenceId(id: string) {
    const parsed = LedgerIdSchema.safeParse(id);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return parsed.data;
  }
  /** 입력/응답을 모두 검증하며 수정 응답이 다른 항목이면 성공으로 공개하지 않는다. */
  private async referenceWrite<I, O extends { id: string }>(
    path: string,
    method: "POST" | "PATCH",
    token: string,
    value: I,
    input: z.ZodType<I>,
    output: z.ZodType<O>,
    id?: string,
  ): Promise<O> {
    const parsed = input.safeParse(value);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    const row = await this.request(path, method, output, token, parsed.data);
    if (id !== undefined && row.id !== id)
      throw new ClientError("INVALID_RESPONSE");
    return row;
  }

  /** @param token 현재 세션. @param input 시도당 고정 UUID가 포함된 수기 거래. 자동 재시도하지 않는다. */
  public async createTransaction(token: string, input: CreateTransactionInput) {
    const parsed = CreateTransactionInputSchema.safeParse(input);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.request(
      "transactions",
      "POST",
      TransactionSchema,
      token,
      parsed.data,
    );
  }
}
