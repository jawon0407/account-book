import {
  OpeningBaselineSaveSchema,
  LedgerIdSchema,
} from "@account-book/contracts";
import {
  Controller,
  Get,
  Patch,
  Inject,
  Param,
  Req,
  UseGuards,
  Header,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { AuthGuard } from "../auth/auth.guard.js";
import { RequireDelegatedScope } from "../auth/delegated-scope.js";
import { input, body, noQuery, owner } from "../core/http-input.js";
import { OpeningBaselinesRepository } from "./opening-baselines.repository.js";

@Controller("v1/accounts/:id/opening-balance")
@UseGuards(AuthGuard)
export class OpeningBaselinesController {
  constructor(
    @Inject(OpeningBaselinesRepository)
    private readonly repository: OpeningBaselinesRepository,
  ) {}
  @Get()
  @RequireDelegatedScope("account:read")
  @Header("Cache-Control", "private, no-store")
  get(@Param("id") id: string, @Req() request: FastifyRequest) {
    noQuery(request);
    return this.repository.get(owner(request), input(LedgerIdSchema, id));
  }
  @Patch()
  @RequireDelegatedScope("account:write")
  @Header("Cache-Control", "private, no-store")
  save(@Param("id") id: string, @Req() request: FastifyRequest) {
    return this.repository.save(
      owner(request),
      input(LedgerIdSchema, id),
      body(OpeningBaselineSaveSchema, request),
    );
  }
}
