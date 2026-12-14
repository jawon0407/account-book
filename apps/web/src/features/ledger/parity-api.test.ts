import { expect, it } from "vitest";
import ky from "ky";
import { buildApiError } from "@account-book/contracts";
import { createLedgerApi } from "./api.js";
const id = "11111111-1111-4111-8111-111111111111", at = "2026-11-11T00:00:00.000Z";
const rule = { id, expectedVersion: 0, name: "식사", enabled: false, kind: "expense" as const, categoryId: id, counterparties: ["상점"], accountId: null, sourceApp: null, minAmount: null, maxAmount: null, weekdays: [], startTime: null, endTime: null };
const mapping = { id, expectedVersion: 1, sourceApp: "com.kbstar.kbbank", parserVersion: "kb-v1" as const, accountSuffix: "1234", accountId: id, enabled: false };
function setup(responses: unknown[]) {
  const requests: Request[] = [];
  const http = ky.create({ prefix: "https://ledger.test/api", fetch: async input => {
    requests.push((input as Request).clone());
    const response = responses.shift();
    return response instanceof Response ? response : Response.json(response);
  } });
  return { api: createLedgerApi(http, id), requests };
}
it("saves rules and mappings with frozen versions, CSRF and user binding", async () => {
  const { expectedVersion: _r, ...r } = rule, { expectedVersion: _m, ...m } = mapping;
  void _r; void _m;
  const { api, requests } = setup([{ csrfToken: "csrf" }, { ...r, version: 1, updatedAt: at }, { csrfToken: "csrf" }, { ...m, version: 2, updatedAt: at }]);
  await api.classificationRules.save(rule); await api.sourceMappings.save(mapping);
  expect(requests.map(r => r.method)).toEqual(["GET", "PATCH", "GET", "PATCH"]);
  expect(await requests[1]!.json()).toEqual(rule);
  expect(await requests[3]!.json()).toEqual(mapping);
  for (const request of requests) { expect(request.headers.get("X-Account-Book-User")).toBe(id); expect(request.cache).toBe("no-store"); }
  expect(requests[1]!.headers.get("X-CSRF-Token")).toBe("csrf");
});
it("previews a rule without sending a save and reads paginated linked reviews", async () => {
  const { api, requests } = setup([{ csrfToken: "csrf" }, { categoryId: id, matchedRuleIds: [id], outcome: "matched" }, { items: [], nextCursor: null }]);
  await api.classificationRules.preview({ ...rule, enabled: true }, id);
  await api.notificationReviews.list({ state: "same", cursor: id });
  expect(new URL(requests[1]!.url).pathname).toBe("/api/classification-rules/preview");
  expect(await requests[1]!.json()).toEqual({ rule: { ...rule, enabled: true }, transactionId: id });
  expect(new URL(requests[2]!.url).searchParams.get("cursor")).toBe(id);
});
it("links only existing transactions and rejects separate before transport", async () => {
  const value = { action: "same" as const, expectedVersion: 2, transactionId: id, transactionVersion: 4 };
  const { api, requests } = setup([{ csrfToken: "csrf" }, { id, receipt: { eventId: id, transactionId: id, status: "linked", timeNeedsReview: false } }]);
  await api.notificationReviews.link(id, value);
  expect(await requests[1]!.json()).toEqual(value);
  await expect(api.notificationReviews.link(id, { action: "separate", expectedVersion: 2 } as never)).rejects.toBeDefined();
  expect(requests).toHaveLength(2);
});
it("never retries conflicts and fails closed on malformed lists", async () => {
  const { api, requests } = setup([{ csrfToken: "csrf" }, Response.json(buildApiError({ code: "LEDGER_VERSION_CONFLICT", retryable: false }), { status: 409 }), { items: [{ secret: "invalid" }] }]);
  await expect(api.sourceMappings.save(mapping)).rejects.toMatchObject({ code: "LEDGER_VERSION_CONFLICT" });
  await expect(api.classificationRules.list()).rejects.toMatchObject({ code: "LEDGER_SERVICE_UNAVAILABLE" });
  expect(requests).toHaveLength(3);
});
it("saves a zero baseline separately from clearing and never posts a transaction", async () => {
  const baseline = { accountId: id, version: 1, amountKrw: 0, referenceAt: at, referenceOn: "2026-11-11", timeZone: "Asia/Seoul", calculatedAt: at, recordedNetChangeKrw: 0, recordedBalanceKrw: 0, uncertainTransactionCount: 0, estimatedTransactionCount: 0, legacyOpeningBalance: false };
  const { api, requests } = setup([baseline, { csrfToken: "csrf" }, baseline, { csrfToken: "csrf" }, { ...baseline, version: 2, amountKrw: null, referenceAt: null, referenceOn: null, timeZone: null, recordedBalanceKrw: null }]);
  await api.openingBalance.get(id);
  await api.openingBalance.save(id, { expectedVersion: 0, amountKrw: 0, referenceAt: at, timeZone: "Asia/Seoul" });
  await api.openingBalance.save(id, { expectedVersion: 1, amountKrw: null, referenceAt: null, timeZone: null });
  expect(requests.map(r => r.method)).toEqual(["GET", "GET", "PATCH", "GET", "PATCH"]);
  expect(await requests[2]!.json()).toMatchObject({ amountKrw: 0, expectedVersion: 0 });
  expect(await requests[4]!.json()).toEqual({ amountKrw: null, expectedVersion: 1, referenceAt: null, timeZone: null });
  expect(new URL(requests[4]!.url).pathname).toBe(`/api/accounts/${id}/opening-balance`);
});
it("requests whole-ledger summaries with normalized CSV filters, not a page cursor", async () => {
  const totals = { count: 0, incomeKrw: 0, expenseKrw: 0, netChangeKrw: 0, transferInKrw: 0, transferOutKrw: 0, linkedReturnKrw: 0, compensationKrw: 0, incomeExcludingTransfersAndReturnsKrw: 0, expenseExcludingTransfersKrw: 0, netConsumptionKrw: 0, uncertainTimeCount: 0 };
  const other = "22222222-2222-4222-8222-222222222222";
  const { api, requests } = setup([{ groupBy: "none", totals, buckets: [] }]);
  await api.summary.get({ accountIds: [other, id], categoryIds: [id], from: "2026-10-01", groupBy: "none" });
  const search = new URL(requests[0]!.url).searchParams;
  expect(search.get("accountIds")).toBe(`${id},${other}`);
  expect(search.get("groupBy")).toBe("none"); expect(search.has("cursor")).toBe(false);
  expect(() => api.summary.get({ cursor: id } as never)).toThrow();
  expect(requests).toHaveLength(1);
});
it("previews and deletes the exact versioned scope with CSRF and no new transaction request", async () => {
  const preview = { transactionId: id, transactions: [{ id, expectedVersion: 3 }], relation: null };
  const transaction = { id, accountId: null, categoryId: null, counterpartyName: null, transferId: null, kind: "expense", amountKrw: 100, memo: null, occurredOn: "2026-11-11", version: 4, deletedAt: at, createdAt: at, updatedAt: at };
  const batch = { id, version: 1, deletedAt: at, restoreUntil: "2026-12-11T00:00:00.000Z", restoredAt: null, relation: null, transactions: [transaction] };
  const { transactions: _transactions, ...header } = batch;
  void _transactions;
  const { api, requests } = setup([{ csrfToken: "csrf" }, preview, { csrfToken: "csrf" }, batch, { items: [{ ...header, transactionCount: 1 }], nextCursor: null }]);
  await api.trash.remove(await api.trash.preview(id)); await api.trash.list();
  expect(requests.map(r => new URL(r.url).pathname)).toEqual(["/api/auth/csrf", "/api/transaction-trash/preview", "/api/auth/csrf", "/api/transaction-trash", "/api/transaction-trash"]);
  expect(await requests[1]!.json()).toEqual({ transactionId: id });
  expect(await requests[3]!.json()).toEqual(preview);
  expect(requests[3]!.headers.get("X-CSRF-Token")).toBe("csrf");
  for (const request of requests) expect(request.headers.get("X-Account-Book-User")).toBe(id);
  expect(new URL(requests[4]!.url).search).toBe("");
});
it("rejects a preview for another root and malformed trash responses", async () => {
  const other = "22222222-2222-4222-8222-222222222222";
  const { api, requests } = setup([{ csrfToken: "csrf" }, { transactionId: other, transactions: [{ id: other, expectedVersion: 1 }], relation: null }, { items: [{ id }] }]);
  await expect(api.trash.preview(id)).rejects.toMatchObject({ code: "LEDGER_SERVICE_UNAVAILABLE" });
  await expect(api.trash.list()).rejects.toMatchObject({ code: "LEDGER_SERVICE_UNAVAILABLE" });
  expect(requests).toHaveLength(3);
});
