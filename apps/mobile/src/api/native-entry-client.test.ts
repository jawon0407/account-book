import { expect, it } from "vitest";
import { NativeClient } from "./native-client";

it("uses fixed no-cookie no-bearer entry endpoints and validates returned payloads", async () => {
  const seen: Request[] = [];
  const client = new NativeClient("https://ledger.example", async input => {
    const request = new Request(input); seen.push(request);
    return new Response(JSON.stringify({ available: true, enabledProviders: ["google"] }), { headers: { "content-type": "application/json" } });
  });
  expect(await client.entry.availability()).toEqual({ available: true, enabledProviders: ["google"] });
  expect(seen[0]?.url).toBe("https://ledger.example/api/native/auth/entry/availability");
  expect(seen[0]?.credentials).toBe("omit"); expect(seen[0]?.redirect).toBe("error"); expect(seen[0]?.headers.has("authorization")).toBe(false);
});

it("rejects malformed redemption locally and performs no network request", async () => {
  let requests = 0;
  const client = new NativeClient("https://ledger.example", async () => { requests++; return new Response(); });
  await expect(client.entry.redeem({ flowId: "bad", deviceId: "bad", code: "bad", verifier: "short" })).rejects.toMatchObject({ code: "AUTH_OAUTH_TRANSACTION_INVALID" });
  expect(requests).toBe(0);
});
