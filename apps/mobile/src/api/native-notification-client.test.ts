import { expect, it, vi } from "vitest";
import { NativeClient } from "./native-client";
const eventId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const input = {
  eventId,
  collectorVersion: 2,
  consentVersion: 3,
  sourceApp: "com.android.shell" as const,
  parserVersion: "kb-v1" as const,
  type: "expense" as const,
  amountKrw: 2000,
  counterpartyName: "Synthetic Shop",
  receivedAt: "2026-11-02T01:00:00.000Z",
};
const receipt = { eventId, transactionId: otherId, timeNeedsReview: true };
it("sends only normalized synthetic data with bearer and binds both results to the event", async () => {
  const requests: Request[] = [];
  const client = new NativeClient("https://ledger.example", async (raw) => {
    requests.push(new Request(raw));
    return Response.json(receipt);
  });
  expect(client.notifications).toBeDefined();
  expect(await client.notifications.create("A".repeat(43), input)).toEqual(
    receipt,
  );
  expect(await client.notifications.get("A".repeat(43), eventId)).toEqual(
    receipt,
  );
  expect(
    requests.map((r) => [r.method, r.url, r.credentials, r.redirect]),
  ).toEqual([
    [
      "POST",
      "https://ledger.example/api/native/notification-transactions",
      "omit",
      "error",
    ],
    [
      "GET",
      `https://ledger.example/api/native/notification-transactions/${eventId}`,
      "omit",
      "error",
    ],
  ]);
  expect(await requests[0]!.json()).toEqual(input);
  expect(
    requests.every(
      (r) => r.headers.get("authorization") === `Bearer ${"A".repeat(43)}`,
    ),
  ).toBe(true);
});
it.each(["create", "get"] as const)(
  "rejects mismatched receipt on %s",
  async (action) => {
    const client = new NativeClient("https://ledger.example", async () =>
      Response.json({ ...receipt, eventId: otherId }),
    );
    await expect(
      action === "create"
        ? client.notifications.create("A".repeat(43), input)
        : client.notifications.get("A".repeat(43), eventId),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  },
);
it("rejects real source/raw identity/time guesses and path injection before HTTP", async () => {
  const transport = vi.fn();
  const client = new NativeClient("https://ledger.example", transport);
  for (const change of [
    { sourceApp: "com.kbstar.kbbank" },
    { rawText: "private" },
    { userId: eventId },
    { localTime: "11/02 10:00" },
  ])
    await expect(
      client.notifications.create("A".repeat(43), {
        ...input,
        ...change,
      } as never),
    ).rejects.toMatchObject({ code: "LEDGER_VALIDATION_FAILED" });
  await expect(
    client.notifications.get("A".repeat(43), "../profile"),
  ).rejects.toMatchObject({ code: "LEDGER_VALIDATION_FAILED" });
  expect(transport).not.toHaveBeenCalled();
});
it("does not retry a lost POST", async () => {
  const transport = vi.fn(async () => {
    throw new Error("private transport detail");
  });
  const client = new NativeClient("https://ledger.example", transport);
  await expect(
    client.notifications.create("A".repeat(43), input),
  ).rejects.toMatchObject({ code: "NETWORK" });
  expect(transport).toHaveBeenCalledTimes(1);
});
