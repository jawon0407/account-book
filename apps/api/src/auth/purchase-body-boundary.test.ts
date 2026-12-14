import "reflect-metadata";
import type { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import {
  CreatePurchaseGroupInputSchema,
  UpdatePurchaseGroupInputSchema,
} from "@account-book/contracts";
import {
  maximumPurchaseBody,
  paddedJson,
} from "../../../../tests/support/purchase-body-size.mjs";
import { AuthGuard } from "./auth.guard.js";
import { DELEGATED_SCOPE } from "./delegated-scope.js";
import { registerRawJsonBody } from "./raw-json-body.js";
import {
  ACCESS_TOKEN_VERIFIER,
  type AccessTokenVerifier,
} from "./jwt-verifier.js";
import { createApiFastifyAdapter } from "../common/request-context.js";
import { LedgerRelationsController } from "../ledger-relations/ledger-relations.controller.js";
import { LedgerRelationsRepository } from "../ledger-relations/ledger-relations.repository.js";
import { registerRequestBodyParsers } from "../main.js";

const id = "00000000-0000-4000-8000-000000000001";
const servers: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});
const verifier: AccessTokenVerifier = {
  verify: async (input) => ({
    clientChannel: "android",
    userId: id,
    sessionId: id,
    scope: input.requiredScope,
    requestId: input.request.requestId,
  }),
};

/** Supplies the route metadata an actual Nest handler has, without any database dependency. */
function context(request: FastifyRequest): ExecutionContext {
  const handler = () => undefined;
  Reflect.defineMetadata(DELEGATED_SCOPE, "transaction:write", handler);
  return {
    getHandler: () => handler,
    getClass: () => Object,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

/** Uses the real parser and guard; only the already separately tested JWT verification port is isolated. */
function server() {
  const app = Fastify();
  registerRawJsonBody(app);
  const guard = new AuthGuard(verifier, new Reflector());
  for (const [method, url] of [
    ["POST", "/v1/purchase-groups"],
    ["PATCH", "/v1/purchase-groups/:id"],
    ["DELETE", "/v1/purchase-groups/:id"],
    ["POST", "/v1/transactions"],
  ] as const) {
    app.route({
      method,
      url,
      handler: async (request) => {
        await guard.canActivate(context(request));
        return {
          bytes: request.rawBody!.byteLength,
          authenticated: !!request.principal,
        };
      },
    });
  }
  servers.push(app);
  return app;
}

const headers = {
  "content-type": "application/json",
  authorization: "Bearer a.b.c",
  "x-request-id": id,
};

describe("purchase mutation body boundary", () => {
  it("preserves purchase-only parser limits when Nest registers the actual controller", async () => {
    const summary = (
      _owner: string,
      input: ReturnType<typeof maximumPurchaseBody>,
    ) => ({
      members: input.transactions.length,
      allocations: input.allocations.length,
    });
    const module = await Test.createTestingModule({
      controllers: [LedgerRelationsController],
      providers: [
        AuthGuard,
        { provide: ACCESS_TOKEN_VERIFIER, useValue: verifier },
        {
          provide: LedgerRelationsRepository,
          useValue: {
            createPurchase: summary,
            updatePurchase: (
              owner: string,
              _id: string,
              input: ReturnType<typeof maximumPurchaseBody>,
            ) => summary(owner, input),
          },
        },
      ],
    }).compile();
    const app = module.createNestApplication<NestFastifyApplication>(
      createApiFastifyAdapter(),
      { logger: false },
    );
    registerRequestBodyParsers(app);
    try {
      await app.init();
      for (const update of [false, true]) {
        const response = await app.inject({
          method: update ? "PATCH" : "POST",
          url: `/v1/purchase-groups${update ? `/${id}` : ""}`,
          headers,
          payload: JSON.stringify(maximumPurchaseBody(update)),
        });
        expect(response.statusCode).toBe(update ? 200 : 201);
        expect(response.json()).toEqual({ members: 100, allocations: 500 });
      }
    } finally {
      await app.close();
    }
  });

  it.each([false, true])(
    "accepts schema-maximum purchase input (update=%s) through parser and guard",
    async (update) => {
      const schema = update
        ? UpdatePurchaseGroupInputSchema
        : CreatePurchaseGroupInputSchema;
      const payload = JSON.stringify(schema.parse(maximumPurchaseBody(update)));
      expect(Buffer.byteLength(payload)).toBeGreaterThan(32_768);
      expect(Buffer.byteLength(payload)).toBeLessThan(131_072);
      const response = await server().inject({
        method: update ? "PATCH" : "POST",
        url: `/v1/purchase-groups${update ? `/${id}` : ""}`,
        headers,
        payload,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        bytes: Buffer.byteLength(payload),
        authenticated: true,
      });
    },
  );

  it.each(["POST", "PATCH"] as const)(
    "enforces the exact 128 KiB %s purchase boundary",
    async (method) => {
      const app = server(),
        url = `/v1/purchase-groups${method === "PATCH" ? `/${id}` : ""}`;
      const accepted = await app.inject({
        method,
        url,
        headers,
        payload: paddedJson({}, 131_072),
      });
      expect(accepted.statusCode).toBe(200);
      const rejected = await app.inject({
        method,
        url,
        headers,
        payload: paddedJson({}, 131_073),
      });
      expect(rejected.statusCode).toBe(413);
    },
  );

  it.each([
    ["POST", "/v1/transactions"],
    ["DELETE", `/v1/purchase-groups/${id}`],
  ] as const)(
    "retains the 32 KiB parser limit for %s %s",
    async (method, url) => {
      const app = server();
      expect(
        (
          await app.inject({
            method,
            url,
            headers,
            payload: paddedJson({}, 32_768),
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await app.inject({
            method,
            url,
            headers,
            payload: paddedJson({}, 32_769),
          })
        ).statusCode,
      ).toBe(413);
    },
  );

  it.each([
    "/v1/purchase-groups?extra=1",
    `/v1/purchase-groups/${id}?extra=1`,
    "/v1/purchase-groups/not-an-id",
  ])(
    "does not extend the parsed-body limit to noncanonical target %s",
    async (url) => {
      const response = await server().inject({
        method: url.startsWith("/v1/purchase-groups/") ? "PATCH" : "POST",
        url,
        headers,
        payload: paddedJson({}, 32_769),
      });
      expect(response.statusCode).toBe(413);
    },
  );

  it.each([
    ["POST", "/v1/purchase-groups", 131_073],
    ["PATCH", `/v1/purchase-groups/${id}`, 131_073],
    ["POST", "/v1/transactions", 32_769],
    ["DELETE", `/v1/purchase-groups/${id}`, 32_769],
  ] as const)(
    "guard independently rejects oversized %s %s",
    async (method, url, length) => {
      const request = {
        method,
        raw: { url, rawHeaders: Object.entries(headers).flat() },
        rawBody: Buffer.from(paddedJson({}, length)),
      } as unknown as FastifyRequest;
      const guard = new AuthGuard(
        {
          verify: async () => {
            throw new Error("VERIFIER_MUST_NOT_RUN");
          },
        },
        new Reflector(),
      );
      await expect(guard.canActivate(context(request))).rejects.toThrow(
        "AUTH_ACCESS_TOKEN_INVALID",
      );
    },
  );
});
