import { z } from "zod";
import {
  TransferLinkListSchema,
  TransferLinkSchema,
  CreateTransferLinkInputSchema,
  type CreateTransferLinkInput,
  RelationUnlinkedSchema,
  UnlinkRelationInputSchema,
  type UnlinkRelationInput,
  PurchaseGroupListSchema,
  PurchaseGroupSchema,
  CreatePurchaseGroupInputSchema,
  type CreatePurchaseGroupInput,
  UpdatePurchaseGroupInputSchema,
  type UpdatePurchaseGroupInput,
  TransactionTrashListSchema,
  TransactionTrashPreviewSchema,
  PreviewTransactionTrashInputSchema,
  TransactionTrashBatchSchema,
  DeleteTransactionBundleInputSchema,
  type DeleteTransactionBundleInput,
  RestoreTransactionBundleInputSchema,
  type RestoreTransactionBundleInput,
  OpeningBaselineSchema,
  OpeningBaselineSaveSchema,
  type OpeningBaselineSave,
  LedgerIdSchema,
  LedgerSummaryQuerySchema,
  LedgerSummarySchema,
  type LedgerSummaryQuery,
  RelationListQuerySchema,
  TrashListQuerySchema,
  type RelationListQuery,
  type TrashListQuery,
} from "@account-book/contracts";
import { ClientError } from "./client-error";
export type FinancialRequest = <T>(
  path: string,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  schema: z.ZodType<T>,
  token: string,
  body?: unknown,
) => Promise<T>;
/** 기존 native 전송 경계를 사용한다. 임의 URL·사용자 ID·자동 재전송을 허용하지 않는다. */
export class NativeFinancialClient {
  constructor(private readonly request: FinancialRequest) {}
  public transfers(token: string, query: RelationListQuery = {}) {
    return this.request(
      this.listPath("transfer-links", RelationListQuerySchema.parse(query)),
      "GET",
      TransferLinkListSchema,
      token,
    );
  }
  public transfer(token: string, id: string) {
    return this.request(
      `transfer-links/${this.id(id)}`,
      "GET",
      TransferLinkSchema,
      token,
    );
  }
  public createTransferLink(token: string, value: CreateTransferLinkInput) {
    const parsed = CreateTransferLinkInputSchema.safeParse(value);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.request(
      `transfer-links`,
      "POST",
      TransferLinkSchema,
      token,
      parsed.data,
    );
  }
  public unlinkTransferLink(
    token: string,
    id: string,
    value: UnlinkRelationInput,
  ) {
    const parsed = UnlinkRelationInputSchema.safeParse(value);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.request(
      `transfer-links/${this.id(id)}`,
      "DELETE",
      RelationUnlinkedSchema,
      token,
      parsed.data,
    );
  }
  public purchases(token: string, query: RelationListQuery = {}) {
    return this.request(
      this.listPath("purchase-groups", RelationListQuerySchema.parse(query)),
      "GET",
      PurchaseGroupListSchema,
      token,
    );
  }
  public purchase(token: string, id: string) {
    return this.request(
      `purchase-groups/${this.id(id)}`,
      "GET",
      PurchaseGroupSchema,
      token,
    );
  }
  public createPurchaseGroup(token: string, value: CreatePurchaseGroupInput) {
    const parsed = CreatePurchaseGroupInputSchema.safeParse(value);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.request(
      `purchase-groups`,
      "POST",
      PurchaseGroupSchema,
      token,
      parsed.data,
    );
  }
  public updatePurchaseGroup(
    token: string,
    id: string,
    value: UpdatePurchaseGroupInput,
  ) {
    const parsed = UpdatePurchaseGroupInputSchema.safeParse(value);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.request(
      `purchase-groups/${this.id(id)}`,
      "PATCH",
      PurchaseGroupSchema,
      token,
      parsed.data,
    );
  }
  public unlinkPurchaseGroup(
    token: string,
    id: string,
    value: UnlinkRelationInput,
  ) {
    const parsed = UnlinkRelationInputSchema.safeParse(value);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.request(
      `purchase-groups/${this.id(id)}`,
      "DELETE",
      RelationUnlinkedSchema,
      token,
      parsed.data,
    );
  }
  public trash(token: string, query: TrashListQuery = {}) {
    return this.request(
      this.listPath("transaction-trash", TrashListQuerySchema.parse(query)),
      "GET",
      TransactionTrashListSchema,
      token,
    );
  }
  public trashDetail(token: string, id: string) {
    return this.request(
      `transaction-trash/${this.id(id)}`,
      "GET",
      TransactionTrashBatchSchema,
      token,
    );
  }
  private listPath(path: string, query: Record<string, unknown>) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      if (value !== undefined) search.set(key, String(value));
    return search.size ? `${path}?${search}` : path;
  }
  public previewTrash(token: string, value: { transactionId: string }) {
    const parsed = PreviewTransactionTrashInputSchema.safeParse(value);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.request(
      `transaction-trash/preview`,
      "POST",
      TransactionTrashPreviewSchema,
      token,
      parsed.data,
    );
  }
  public deleteBundle(token: string, value: DeleteTransactionBundleInput) {
    const parsed = DeleteTransactionBundleInputSchema.safeParse(value);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.request(
      `transaction-trash`,
      "POST",
      TransactionTrashBatchSchema,
      token,
      parsed.data,
    );
  }
  public restoreBundle(
    token: string,
    id: string,
    value: RestoreTransactionBundleInput,
  ) {
    const parsed = RestoreTransactionBundleInputSchema.safeParse(value);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.request(
      `transaction-trash/${this.id(id)}/restore`,
      "POST",
      TransactionTrashBatchSchema,
      token,
      parsed.data,
    );
  }
  public openingBaseline(token: string, id: string) {
    return this.request(
      `accounts/${this.id(id)}/opening-balance`,
      "GET",
      OpeningBaselineSchema,
      token,
    );
  }
  public saveOpeningBaseline(
    token: string,
    id: string,
    value: OpeningBaselineSave,
  ) {
    const parsed = OpeningBaselineSaveSchema.safeParse(value);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return this.request(
      `accounts/${this.id(id)}/opening-balance`,
      "PATCH",
      OpeningBaselineSchema,
      token,
      parsed.data,
    );
  }
  public ledgerSummary(raw: LedgerSummaryQuery, token: string) {
    const value = LedgerSummaryQuerySchema.safeParse(raw);
    if (!value.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    const query = new URLSearchParams();
    for (const [key, item] of Object.entries(value.data))
      if (item !== undefined)
        query.set(key, Array.isArray(item) ? item.join(",") : item);
    return this.request(
      `ledger-summary?${query}`,
      "GET",
      LedgerSummarySchema,
      token,
    );
  }
  private id(value: string) {
    const parsed = LedgerIdSchema.safeParse(value);
    if (!parsed.success) throw new ClientError("LEDGER_VALIDATION_FAILED");
    return parsed.data;
  }
}
