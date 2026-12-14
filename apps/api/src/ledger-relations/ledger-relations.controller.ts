import {
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import {
  CreateTransferLinkInputSchema,
  CreatePurchaseGroupInputSchema,
  UpdatePurchaseGroupInputSchema,
  UnlinkRelationInputSchema,
  DeleteTransactionBundleInputSchema,
  RestoreTransactionBundleInputSchema,
  PreviewTransactionTrashInputSchema,
  RelationListQuerySchema,
  TrashListQuerySchema,
} from "@account-book/contracts";
import { AuthGuard } from "../auth/auth.guard.js";
import { RequireDelegatedScope } from "../auth/delegated-scope.js";
import { body, owner, input, noQuery } from "../core/http-input.js";
import { LedgerRelationsRepository } from "./ledger-relations.repository.js";

/** Both PC and Android may manage relationships of existing transactions; neither route creates money. */
@Controller("v1")
@UseGuards(AuthGuard)
export class LedgerRelationsController {
  /** @param repository User-scoped relation operations. */
  public constructor(
    @Inject(LedgerRelationsRepository)
    private readonly repository: LedgerRelationsRepository,
  ) {}
  /** @param request Authenticated read. */
  @Get("transfer-links")
  @RequireDelegatedScope("transaction:read")
  @Header("Cache-Control", "private, no-store")
  public transfers(@Req() request: FastifyRequest) {
    return this.repository.listTransfers(
      owner(request),
      input(RelationListQuerySchema, request.query),
    );
  }
  @Get("transfer-links/:id")
  @RequireDelegatedScope("transaction:read")
  @Header("Cache-Control", "private, no-store")
  public transfer(@Param("id") id: string, @Req() request: FastifyRequest) {
    noQuery(request);
    return this.repository.getTransfer(owner(request), id);
  }
  /** @param request Existing pair and versions. */
  @Post("transfer-links")
  @RequireDelegatedScope("transaction:write")
  @Header("Cache-Control", "private, no-store")
  public createTransfer(@Req() request: FastifyRequest) {
    return this.repository.createTransfer(
      owner(request),
      body(CreateTransferLinkInputSchema, request),
    );
  }
  /** @param id Link. @param request Exact versions. */
  @Delete("transfer-links/:id")
  @RequireDelegatedScope("transaction:write")
  @Header("Cache-Control", "private, no-store")
  public unlinkTransfer(
    @Param("id") id: string,
    @Req() request: FastifyRequest,
  ) {
    return this.repository.unlinkTransfer(
      owner(request),
      id,
      body(UnlinkRelationInputSchema, request),
    );
  }
  /** @param request Authenticated read. */
  @Get("purchase-groups")
  @RequireDelegatedScope("transaction:read")
  @Header("Cache-Control", "private, no-store")
  public purchases(@Req() request: FastifyRequest) {
    return this.repository.listPurchases(
      owner(request),
      input(RelationListQuerySchema, request.query),
    );
  }
  @Get("purchase-groups/:id")
  @RequireDelegatedScope("transaction:read")
  @Header("Cache-Control", "private, no-store")
  public purchase(@Param("id") id: string, @Req() request: FastifyRequest) {
    noQuery(request);
    return this.repository.getPurchase(owner(request), id);
  }
  /** @param request Membership and allocations. */
  @Post("purchase-groups")
  @RequireDelegatedScope("transaction:write")
  @Header("Cache-Control", "private, no-store")
  public createPurchase(@Req() request: FastifyRequest) {
    return this.repository.createPurchase(
      owner(request),
      body(CreatePurchaseGroupInputSchema, request),
    );
  }
  /** @param id Group. @param request Full replacement and versions. */
  @Patch("purchase-groups/:id")
  @RequireDelegatedScope("transaction:write")
  @Header("Cache-Control", "private, no-store")
  public updatePurchase(
    @Param("id") id: string,
    @Req() request: FastifyRequest,
  ) {
    return this.repository.updatePurchase(
      owner(request),
      id,
      body(UpdatePurchaseGroupInputSchema, request),
    );
  }
  /** @param id Group. @param request Full version scope. */
  @Delete("purchase-groups/:id")
  @RequireDelegatedScope("transaction:write")
  @Header("Cache-Control", "private, no-store")
  public unlinkPurchase(
    @Param("id") id: string,
    @Req() request: FastifyRequest,
  ) {
    return this.repository.unlinkPurchase(
      owner(request),
      id,
      body(UnlinkRelationInputSchema, request),
    );
  }
  /** @param request Authenticated trash read. */
  @Get("transaction-trash")
  @RequireDelegatedScope("transaction:read")
  @Header("Cache-Control", "private, no-store")
  public trash(@Req() request: FastifyRequest) {
    return this.repository.listTrash(
      owner(request),
      input(TrashListQuerySchema, request.query),
    );
  }
  @Get("transaction-trash/:id")
  @RequireDelegatedScope("transaction:read")
  @Header("Cache-Control", "private, no-store")
  public trashDetail(@Param("id") id: string, @Req() request: FastifyRequest) {
    noQuery(request);
    return this.repository.getTrash(owner(request), id);
  }
  /** @param request Root transaction. */
  @Post("transaction-trash/preview")
  @RequireDelegatedScope("transaction:read")
  @Header("Cache-Control", "private, no-store")
  public preview(@Req() request: FastifyRequest) {
    return this.repository.previewTrash(
      owner(request),
      body(PreviewTransactionTrashInputSchema, request).transactionId,
    );
  }
  /** @param request Acknowledged exact scope. */
  @Post("transaction-trash")
  @RequireDelegatedScope("transaction:write")
  @Header("Cache-Control", "private, no-store")
  public remove(@Req() request: FastifyRequest) {
    return this.repository.deleteBundle(
      owner(request),
      body(DeleteTransactionBundleInputSchema, request),
    );
  }
  /** @param id Batch. @param request Expected version. */
  @Post("transaction-trash/:id/restore")
  @RequireDelegatedScope("transaction:write")
  @Header("Cache-Control", "private, no-store")
  public restore(@Param("id") id: string, @Req() request: FastifyRequest) {
    return this.repository.restoreBundle(
      owner(request),
      id,
      body(RestoreTransactionBundleInputSchema, request),
    );
  }
}
