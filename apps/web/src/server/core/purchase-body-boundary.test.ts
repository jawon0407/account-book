import { buildApiError } from "@account-book/contracts";
import { describe, expect, it } from "vitest";
import {
  maximumPurchaseBody,
  paddedJson,
} from "../../../../../tests/support/purchase-body-size.mjs";
import { SESSION_COOKIE_NAME } from "../security/auth-cookie.js";
import { issueCsrfToken } from "../security/csrf.js";
import { CoreController } from "./core-controller.js";

const id = "00000000-0000-4000-8000-000000000001";
const origin = "https://app.example.test";
const now = new Date("2040-01-01T00:00:00Z");
const selector = Buffer.alloc(32, 1).toString("base64url");
const csrfKey = Buffer.alloc(32, 2);

/** Only persistence and HTTP are isolated; the public authentication and body boundaries stay real. */
function setup(channel: "web" | "android") {
  let sentBytes = 0;
  const controller = new CoreController(
    {
      configuredOrigin: new URL(origin),
      csrfKey,
      now: () => now,
      sessions: {
        resolve: async () => ({
          accessToken: "test-access",
          refreshToken: "test-refresh",
          sessionId: id,
          userId: id,
          supabaseSessionId: id,
          accessTokenExpiresAt: new Date(now.getTime() + 600_000),
          rotationVersion: 1,
          clientChannel: channel,
          deviceId: channel === "android" ? id : null,
        }),
      },
      delegatedApiClient: {
        request: async (input) => {
          sentBytes = input.body.byteLength;
          // A business conflict proves that the complete valid input reached the upstream boundary.
          return Response.json(
            buildApiError({
              code: "LEDGER_VERSION_CONFLICT",
              retryable: false,
            }),
            { status: 409 },
          );
        },
      },
    },
    channel === "web"
      ? { channel }
      : { channel, limiter: { consume: async () => true } },
  );
  const headers = new Headers({ "content-type": "application/json" });
  if (channel === "android") headers.set("authorization", `Bearer ${selector}`);
  else {
    headers.set("cookie", `${SESSION_COOKIE_NAME}=${selector}`);
    headers.set("origin", origin);
    headers.set("sec-fetch-site", "same-origin");
    headers.set("x-csrf-token", issueCsrfToken({ selector }, now, csrfKey));
  }
  return {
    controller,
    sentBytes: () => sentBytes,
    request: (method: string, path: string, body: string) =>
      new Request(
        `${origin}/api/${channel === "android" ? "native/" : ""}${path}`,
        { method, headers, body },
      ),
  };
}

describe.each(["web", "android"] as const)(
  "%s purchase BFF body limits",
  (channel) => {
    it.each([false, true])(
      "forwards schema-maximum purchase bodies and accepts exactly 128 KiB (update=%s)",
      async (update) => {
        const app = setup(channel),
          payload = maximumPurchaseBody(update);
        const response = await app.controller.handle(
          update ? "purchasesUpdate" : "purchasesCreate",
          app.request(
            update ? "PATCH" : "POST",
            `purchase-groups${update ? `/${id}` : ""}`,
            paddedJson(payload, 131_072),
          ),
          update ? { id } : {},
        );
        expect(response.status).toBe(409);
        expect((await response.json()).code).toBe("LEDGER_VERSION_CONFLICT");
        expect(app.sentBytes()).toBe(
          Buffer.byteLength(JSON.stringify(payload)),
        );
        expect(app.sentBytes()).toBeGreaterThan(32_768);
      },
    );

    it.each([false, true])(
      "rejects purchase bodies one byte above 128 KiB before delegation (update=%s)",
      async (update) => {
        const app = setup(channel);
        const response = await app.controller.handle(
          update ? "purchasesUpdate" : "purchasesCreate",
          app.request(
            update ? "PATCH" : "POST",
            `purchase-groups${update ? `/${id}` : ""}`,
            paddedJson(maximumPurchaseBody(update), 131_073),
          ),
          update ? { id } : {},
        );
        expect(response.status).toBe(400);
        expect(app.sentBytes()).toBe(0);
      },
    );

    it("retains the unrelated public mutation limit of 16 KiB", async () => {
      const app = setup(channel);
      const payload = {
        expectedVersion: 1,
        transactions: [{ id, expectedVersion: 1 }],
      };
      const response = await app.controller.handle(
        "purchasesUnlink",
        app.request(
          "DELETE",
          `purchase-groups/${id}`,
          paddedJson(payload, 16_385),
        ),
        { id },
      );
      expect(response.status).toBe(400);
      expect(app.sentBytes()).toBe(0);
    });
  },
);
