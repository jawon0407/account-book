import {
  ClassificationRuleSaveSchema,
  ClassificationPreviewInputSchema,
} from "@account-book/contracts";
import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { AuthGuard } from "../auth/auth.guard.js";
import { RequireDelegatedScope } from "../auth/delegated-scope.js";
import { body, owner } from "../core/http-input.js";
import { ClassificationRulesRepository } from "./classification-rules.repository.js";
@Controller("v1/classification-rules")
@UseGuards(AuthGuard)
export class ClassificationRulesController {
  constructor(
    @Inject(ClassificationRulesRepository)
    private readonly repository: ClassificationRulesRepository,
  ) {}
  @Get()
  @RequireDelegatedScope("category:read")
  @Header("Cache-Control", "private, no-store")
  list(@Req() request: FastifyRequest) {
    return this.repository.list(owner(request));
  }
  @Patch()
  @RequireDelegatedScope("category:write")
  @Header("Cache-Control", "private, no-store")
  save(@Req() request: FastifyRequest) {
    return this.repository.save(
      owner(request),
      body(ClassificationRuleSaveSchema, request),
    );
  }
  @Post("preview")
  @HttpCode(200)
  @RequireDelegatedScope("transaction:read")
  @Header("Cache-Control", "private, no-store")
  preview(@Req() request: FastifyRequest) {
    return this.repository.preview(
      owner(request),
      body(ClassificationPreviewInputSchema, request),
    );
  }
}
