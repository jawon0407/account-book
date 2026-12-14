import { expect, it, vi } from "vitest";
import { NativeClient } from "./native-client";
const token = "A".repeat(43), id = "11111111-1111-4111-8111-111111111111", key = "22222222-2222-4222-8222-222222222222", stamp = "2026-11-04T00:00:00.000Z";
const account = { id, name: "합성", kind: "bank", currentBalanceKrw: 0, version: 1, archivedAt: null, createdAt: stamp, updatedAt: stamp };
const category = { id, name: "합성", kind: "expense", sortOrder: 0, version: 1, archivedAt: null, createdAt: stamp, updatedAt: stamp };
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
it("uses authenticated create, update and archive routes with minimal bodies", async () => {
  const requests: Request[] = [];
  const client = new NativeClient("https://ledger.example", async raw => { const request = new Request(raw); requests.push(request); return json(request.url.includes("categories") ? category : account); });
  await client.ledger.createAccount(token, { name: "합성", kind: "bank", idempotencyKey: key });
  await client.ledger.updateAccount(token, id, { name: "합성", expectedVersion: 1 });
  await client.ledger.archiveAccount(token, id, { expectedVersion: 1 });
  await client.ledger.createCategory(token, { name: "합성", kind: "expense", sortOrder: 0, idempotencyKey: key });
  await client.ledger.updateCategory(token, id, { name: "합성", expectedVersion: 1 });
  await client.ledger.archiveCategory(token, id, { expectedVersion: 1 });
  expect(requests.map(request => [request.method, new URL(request.url).pathname])).toEqual([
    ["POST", "/api/native/accounts"], ["PATCH", `/api/native/accounts/${id}`], ["POST", `/api/native/accounts/${id}/archive`],
    ["POST", "/api/native/categories"], ["PATCH", `/api/native/categories/${id}`], ["POST", `/api/native/categories/${id}/archive`],
  ]);
  for (const request of requests) { expect(request.headers.get("authorization")).toBe(`Bearer ${token}`); expect(request.credentials).toBe("omit"); }
  expect(await requests[2]!.json()).toEqual({ expectedVersion: 1 });
});
it("rejects invalid paths, injected owners and mismatched response IDs", async () => {
  const transport = vi.fn().mockResolvedValue(json({ ...account, id: key })); const client = new NativeClient("https://ledger.example", transport);
  expect(() => client.ledger.archiveAccount(token, "../profile", { expectedVersion: 1 })).toThrow();
  await expect(client.ledger.createAccount(token, { name: "合成", kind: "bank", idempotencyKey: key, userId: id } as never)).rejects.toThrow();
  expect(transport).not.toHaveBeenCalled();
  await expect(client.ledger.updateAccount(token, id, { name: "새 이름", expectedVersion: 1 })).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
});
it("requests archived references and server-wide review filters explicitly", async () => {
  const urls: string[] = []; const client = new NativeClient("https://ledger.example", async raw => { const request = new Request(raw); urls.push(request.url); return json(request.url.includes("transactions") ? { items: [], nextCursor: null } : { items: [] }); });
  await client.ledger.accounts(token, true); await client.ledger.categories(token, true);
  await client.transactions(token, undefined, { review: "uncategorized" });
  expect(urls[0]).toContain("includeArchived=true"); expect(urls[1]).toContain("includeArchived=true"); expect(urls[2]).toContain("review=uncategorized");
  await expect(client.transactions(token, undefined, { review: "invalid" } as never)).rejects.toThrow(); expect(urls).toHaveLength(3);
});
