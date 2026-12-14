import {
  ResolveNotificationReviewSchema,
  NotificationReviewQuerySchema,
} from "@account-book/contracts";
import { input } from "../core/validation.js";
import {
  Controller,
  Get,
  Header,
  Inject,
  Patch,
  Param,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { AuthGuard } from "../auth/auth.guard.js";
import { RequireDelegatedScope } from "../auth/delegated-scope.js";
import { body, owner } from "../core/http-input.js";
import { NotificationReviewsRepository } from "./notification-reviews.repository.js";
@Controller("v1/notification-reviews")
@UseGuards(AuthGuard)
export class NotificationReviewsController {
  constructor(
    @Inject(NotificationReviewsRepository)
    private readonly repository: NotificationReviewsRepository,
  ) {}
  @Get()
  @RequireDelegatedScope("transaction:read")
  @Header("Cache-Control", "private, no-store")
  list(@Req() request: FastifyRequest) {
    return this.repository.list(
      owner(request),
      input(NotificationReviewQuerySchema, request.query),
    );
  }
  @Patch(":id")
  @RequireDelegatedScope("transaction:write")
  @Header("Cache-Control", "private, no-store")
  resolve(@Req() request: FastifyRequest, @Param("id") id: string) {
    return this.repository.resolve(
      owner(request),
      id,
      body(ResolveNotificationReviewSchema, request),
    );
  }
}
