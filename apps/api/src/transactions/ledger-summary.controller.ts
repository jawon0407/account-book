import { LedgerSummaryQuerySchema } from "@account-book/contracts";
import {
  Controller,
  Get,
  Inject,
  Req,
  UseGuards,
  Header,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { AuthGuard } from "../auth/auth.guard.js";
import { RequireDelegatedScope } from "../auth/delegated-scope.js";
import { owner, input } from "../core/http-input.js";
import { CoreError } from "../core/core-error.js";
import { LedgerSummaryRepository } from "./ledger-summary.repository.js";
/** CSV 복수 필터를 strict 계약으로 바꾼다. 중복/배열/알 수 없는 필드는 거부한다. */
export function parseSummaryQuery(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
  const value = { ...raw } as Record<string, unknown>;
  for (const key of ["accountIds", "categoryIds"])
    if (value[key] !== undefined) {
      if (typeof value[key] !== "string")
        throw new CoreError("LEDGER_VALIDATION_FAILED", 400);
      value[key] = value[key].split(",");
    }
  return input(LedgerSummaryQuerySchema, value);
}
@Controller("v1/ledger-summary")
@UseGuards(AuthGuard)
export class LedgerSummaryController {
  constructor(
    @Inject(LedgerSummaryRepository)
    private readonly repository: LedgerSummaryRepository,
  ) {}
  @Get()
  @RequireDelegatedScope("transaction:read")
  @Header("Cache-Control", "private, no-store")
  get(@Req() request: FastifyRequest) {
    return this.repository.get(
      owner(request),
      parseSummaryQuery(request.query),
    );
  }
}
