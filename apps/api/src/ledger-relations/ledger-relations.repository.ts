import {
  CreateTransferLinkInputSchema,
  CreatePurchaseGroupInputSchema,
  UpdatePurchaseGroupInputSchema,
  UnlinkRelationInputSchema,
  DeleteTransactionBundleInputSchema,
  RestoreTransactionBundleInputSchema,
  LedgerIdSchema,
  type CreateTransferLinkInput,
  type CreatePurchaseGroupInput,
  type UpdatePurchaseGroupInput,
  type UnlinkRelationInput,
  type DeleteTransactionBundleInput,
  type RestoreTransactionBundleInput,
  type RelationListQuery,
  type TrashListQuery,
} from "@account-book/contracts";
import { UserDatabase, type DbClient } from "../core/user-database.js";
import { input } from "../core/validation.js";
import { lockOwner } from "./relation-input.js";
import { readTransfer, readPurchase, readTrash } from "./relation-mapping.js";
import { createTransfer, unlinkTransfer } from "./transfer-commands.js";
import {
  createPurchase,
  replacePurchase,
  unlinkPurchase,
} from "./purchase-commands.js";
import { previewTrash, deleteBundle, restoreBundle } from "./trash-commands.js";
import { listTransfers, listPurchases, listTrash } from "./relation-list.js";
import { CoreError } from "../core/core-error.js";

/** Existing-ledger relationships share the owner → transaction-ID lock order with ordinary editing. */
export class LedgerRelationsRepository {
  /** @param database Minimum-privilege user transaction boundary. */
  public constructor(private readonly database: UserDatabase) {}
  /** @param userId Owner. @param operation Atomic command or consistent relation read. */
  private run<T>(userId: string, operation: (client: DbClient) => Promise<T>) {
    return this.database.run(userId, async (client) => {
      await lockOwner(client, userId);
      return operation(client);
    });
  }
  /** @param userId Owner. @returns Active transfer links. */
  public listTransfers(userId: string, query: RelationListQuery = {}) {
    return this.run(userId, (client) => listTransfers(client, userId, query));
  }
  /** @param userId Owner. @param id Selected transfer, never expanded during list reads. */
  public getTransfer(userId: string, id: string) {
    const target = input(LedgerIdSchema, id);
    return this.run(userId, (client) => readTransfer(client, userId, target));
  }
  /** @param userId Owner. @param raw Existing transaction pair. */
  public createTransfer(userId: string, raw: CreateTransferLinkInput) {
    const value = input(CreateTransferLinkInputSchema, raw);
    return this.run(userId, (client) => createTransfer(client, userId, value));
  }
  /** @param userId Owner. @param id Link. @param raw Versions. */
  public unlinkTransfer(userId: string, id: string, raw: UnlinkRelationInput) {
    const target = input(LedgerIdSchema, id),
      value = input(UnlinkRelationInputSchema, raw);
    return this.run(userId, (client) =>
      unlinkTransfer(client, userId, target, value),
    );
  }
  /** @param userId Owner. @returns Active purchase groups. */
  public listPurchases(userId: string, query: RelationListQuery = {}) {
    return this.run(userId, (client) => listPurchases(client, userId, query));
  }
  /** @param userId Owner. @param id Selected purchase; at most 100 transactions and 500 allocations. */
  public getPurchase(userId: string, id: string) {
    const target = input(LedgerIdSchema, id);
    return this.run(userId, (client) => readPurchase(client, userId, target));
  }
  /** @param userId Owner. @param raw Membership and allocations. */
  public createPurchase(userId: string, raw: CreatePurchaseGroupInput) {
    const value = input(CreatePurchaseGroupInputSchema, raw);
    return this.run(userId, (client) => createPurchase(client, userId, value));
  }
  /** @param userId Owner. @param id Group. @param raw Replacement and versions. */
  public updatePurchase(
    userId: string,
    id: string,
    raw: UpdatePurchaseGroupInput,
  ) {
    const target = input(LedgerIdSchema, id),
      value = input(UpdatePurchaseGroupInputSchema, raw);
    return this.run(userId, (client) =>
      replacePurchase(client, userId, target, value),
    );
  }
  /** @param userId Owner. @param id Group. @param raw Full member versions. */
  public unlinkPurchase(userId: string, id: string, raw: UnlinkRelationInput) {
    const target = input(LedgerIdSchema, id),
      value = input(UnlinkRelationInputSchema, raw);
    return this.run(userId, (client) =>
      unlinkPurchase(client, userId, target, value),
    );
  }
  /** @param userId Owner. @param transactionId Root transaction. */
  public previewTrash(userId: string, transactionId: string) {
    const id = input(LedgerIdSchema, transactionId);
    return this.run(userId, (client) => previewTrash(client, userId, id));
  }
  /** @param userId Owner. @param raw Exact acknowledged preview. */
  public deleteBundle(userId: string, raw: DeleteTransactionBundleInput) {
    const value = input(DeleteTransactionBundleInputSchema, raw);
    return this.run(userId, (client) => deleteBundle(client, userId, value));
  }
  /** @param userId Owner. @returns Restorable, not-yet-restored deletion batches. */
  public listTrash(userId: string, query: TrashListQuery = {}) {
    return this.run(userId, (client) => listTrash(client, userId, query));
  }
  /** @param userId Owner. @param id Selected, still-restorable deletion batch. */
  public getTrash(userId: string, id: string) {
    const target = input(LedgerIdSchema, id);
    return this.run(userId, async (client) => {
      const row = (
        await client.query(
          "select id from finance.transaction_trash_batches where user_id=$1 and id=$2 and restored_at is null and clock_timestamp()<deleted_at+interval '30 days'",
          [userId, target],
        )
      ).rows[0];
      if (!row) throw new CoreError("LEDGER_NOT_FOUND", 404);
      return readTrash(client, userId, target);
    });
  }
  /** @param userId Owner. @param id Batch. @param raw Expected batch version. */
  public restoreBundle(
    userId: string,
    id: string,
    raw: RestoreTransactionBundleInput,
  ) {
    const target = input(LedgerIdSchema, id),
      value = input(RestoreTransactionBundleInputSchema, raw);
    return this.run(userId, (client) =>
      restoreBundle(client, userId, target, value),
    );
  }
}
