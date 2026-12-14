import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  maximumPurchaseBody,
  paddedJson,
} from "../../../../../tests/support/purchase-body-size.mjs";
import {
  DelegatedJwtSigner,
  type DelegatedSignInput,
} from "./delegated-jwt-signer.js";

const id = "00000000-0000-4000-8000-000000000001";
const signer = new DelegatedJwtSigner({
  keyId: "body-size-test",
  privateKey: generateKeyPairSync("ec", { namedCurve: "prime256v1" })
    .privateKey,
  now: () => new Date("2040-01-01T00:00:00Z"),
});
const input = (
  method: DelegatedSignInput["method"],
  target: string,
  body: string,
): DelegatedSignInput => ({
  method,
  target,
  body: Buffer.from(body),
  contentType: "application/json",
  scope: "transaction:write",
  clientChannel: "android",
  userId: id,
  sessionId: id,
});

describe("delegated purchase signing limits", () => {
  it.each([false, true])(
    "signs schema-maximum purchase bodies (update=%s)",
    async (update) => {
      await expect(
        signer.sign(
          input(
            update ? "PATCH" : "POST",
            `/v1/purchase-groups${update ? `/${id}` : ""}`,
            JSON.stringify(maximumPurchaseBody(update)),
          ),
        ),
      ).resolves.toHaveProperty("token");
    },
  );

  it.each([
    ["POST", "/v1/purchase-groups", 131_072],
    ["PATCH", `/v1/purchase-groups/${id}`, 131_072],
    ["POST", "/v1/transactions", 32_768],
    ["DELETE", `/v1/purchase-groups/${id}`, 32_768],
    ["POST", "/v1/purchase-groups?extra=1", 32_768],
    ["PATCH", "/v1/purchase-groups/not-an-id", 32_768],
    ["POST", "/v1/purchase-groups/", 32_768],
    ["PUT", `/v1/purchase-groups/${id}`, 32_768],
  ] as const)(
    "enforces the exact delegated byte boundary for %s %s",
    async (method, target, limit) => {
      await expect(
        signer.sign(input(method, target, paddedJson({}, limit))),
      ).resolves.toHaveProperty("token");
      const outcome = await signer
        .sign(input(method, target, paddedJson({}, limit + 1)))
        .then(
          () => "signed",
          (error) =>
            error instanceof Error ? error.message : "unexpected error",
        );
      expect(outcome).toBe("DELEGATED_JWT_INVALID");
    },
  );
});
