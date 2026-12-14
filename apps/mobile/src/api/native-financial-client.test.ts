import { expect, it } from "vitest";
import { NativeClient } from "./native-client";
const id = "11111111-1111-4111-8111-111111111111",
  token = "A".repeat(43);
it("uses bounded native list paths, validates query before transport, and reads details only on demand", async () => {
  const requests: Request[] = [];
  const client = new NativeClient("https://app.example.test", async (input) => {
    const request = input as Request;
    requests.push(request.clone());
    return Response.json({ items: [], nextCursor: null });
  });
  await client.ledger.financial.transfers(token, {
    limit: 20,
    transactionId: id,
  });
  await client.ledger.financial.purchases(token, { limit: 1, cursor: id });
  await client.ledger.financial.trash(token, { limit: 50, cursor: id });
  expect(requests.map((request) => new URL(request.url).pathname)).toEqual([
    "/api/native/transfer-links",
    "/api/native/purchase-groups",
    "/api/native/transaction-trash",
  ]);
  expect(new URL(requests[0]!.url).searchParams.get("transactionId")).toBe(id);
  expect(new URL(requests[1]!.url).searchParams.get("cursor")).toBe(id);
  expect(new URL(requests[2]!.url).searchParams.get("limit")).toBe("50");
  expect(() => client.ledger.financial.trash(token, { limit: 51 })).toThrow();
  expect(() =>
    client.ledger.financial.trash(token, { transactionId: id } as never),
  ).toThrow();
  expect(() => client.ledger.financial.purchase(token, "../other")).toThrow();
  expect(requests).toHaveLength(3);
  await expect(
    client.ledger.financial.purchase(token, id),
  ).rejects.toBeDefined();
  expect(new URL(requests[3]!.url).pathname).toBe(
    `/api/native/purchase-groups/${id}`,
  );
  for (const request of requests)
    expect(request.headers.get("authorization")).toBe(`Bearer ${token}`);
});
