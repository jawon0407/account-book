import {SourceMappingSaveSchema} from "@account-book/contracts";
import {Controller,Get,Header,Inject,Patch,Req,UseGuards} from "@nestjs/common";
import type {FastifyRequest} from "fastify";
import {AuthGuard} from "../auth/auth.guard.js";
import {RequireDelegatedScope} from "../auth/delegated-scope.js";
import {body,owner} from "../core/http-input.js";
import {SourceMappingsRepository} from "./source-mappings.repository.js";
@Controller("v1/source-mappings") @UseGuards(AuthGuard)
export class SourceMappingsController {
  constructor(@Inject(SourceMappingsRepository)private readonly repository:SourceMappingsRepository){}
  @Get() @RequireDelegatedScope("account:read") @Header("Cache-Control","private, no-store")
  list(@Req()request:FastifyRequest){return this.repository.list(owner(request));}
  @Patch() @RequireDelegatedScope("account:write") @Header("Cache-Control","private, no-store")
  save(@Req()request:FastifyRequest){return this.repository.save(owner(request),body(SourceMappingSaveSchema,request));}
}
