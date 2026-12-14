// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ky from "ky";
import { buildApiError, type Transaction, type TransactionTrashPreview } from "@account-book/contracts";
import { createLedgerApi, type LedgerApi } from "./api.js";
import { ApiClientError } from "../../lib/http/api-client.js";
import { TransactionDeleteForm } from "./transactions/transaction-delete-form.js";
import { TransactionTrashPage } from "./transaction-trash-page.js";
import { createPrivateClient } from "./session-cache.js";

const state = vi.hoisted(() => ({ api: null as LedgerApi | null, user: "11111111-1111-4111-8111-111111111111" }));
vi.mock("./session.js", () => ({ useLedgerApi: () => state.api!, useLedgerUser: () => state.user }));
const id = "11111111-1111-4111-8111-111111111111", other = "22222222-2222-4222-8222-222222222222", batchId = "33333333-3333-4333-8333-333333333333";
const at = "2026-11-11T00:00:00.000Z";
const row: Transaction = { id, accountId: null, categoryId: null, counterpartyName: "합성 구매", transferId: null, kind: "expense", amountKrw: 100, memo: "확인할 지출", occurredOn: "2026-11-10", version: 3, deletedAt: null, createdAt: at, updatedAt: at };
const refund: Transaction = { ...row, id: other, kind: "income", amountKrw: 50, occurredOn: "2026-11-11", counterpartyName: "합성 환불", memo: null, version: 7 };
const preview: TransactionTrashPreview = { transactionId: id, transactions: [{ id, expectedVersion: 3 }, { id: other, expectedVersion: 7 }], relation: { kind: "purchase", id: batchId, expectedVersion: 2 } };
const batch = { id: batchId, version: 1, deletedAt: at, restoreUntil: "2026-12-11T00:00:00.000Z", restoredAt: null, relation: { ...preview.relation!, expectedVersion: 3 }, transactions: [{ ...row, version: 4, deletedAt: at }, { ...refund, version: 8, deletedAt: at }] };
const summary = (({ transactions, ...header }) => ({ ...header, transactionCount: transactions.length }))(batch);
function trashRead(request: Request, detail = batch, empty = false) {
  const path = new URL(request.url).pathname;
  if (path === `/api/transaction-trash/${batchId}`) return Response.json(detail);
  if (path === "/api/transaction-trash") return Response.json({ items: empty ? [] : [{ ...summary, restoreUntil: detail.restoreUntil }], nextCursor: null });
  throw new Error("Unexpected read path");
}
const clients: QueryClient[] = [];
const noop = () => undefined;
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients.length = 0; state.user = id; });
function show(element: React.ReactNode, client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
  clients.push(client); return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}
function api(handler: (request: Request) => Promise<Response>) {
  const requests: Request[] = [];
  state.api = createLedgerApi(ky.create({ prefix: "https://ledger.test/api", fetch: async input => {
    const request = (input as Request).clone(); requests.push(request.clone());
    return new URL(request.url).pathname.endsWith("/auth/csrf") ? Response.json({ csrfToken: "csrf" }) : handler(request);
  } }), state.user);
  return requests;
}

it("does not delete a partial preview, reads one page per click and sends only the exact acknowledged scope", async () => {
  const remove = vi.fn(async () => batch), saved = vi.fn();
  const read = vi.fn().mockResolvedValueOnce({ items: [{ ...row, id: batchId }], nextCursor: "page2" })
    .mockResolvedValueOnce({ items: [refund], nextCursor: null });
  show(<TransactionDeleteForm row={row} snapshots={[row]} accounts={[]} onPreview={async () => preview} onReadPage={read} onDelete={remove} onDeleted={saved} onClose={noop} />);
  await screen.findByText("상세 확인 1 / 삭제 대상 2건");
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "삭제하기" })); expect(remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "삭제 대상 상세 더 불러오기" }));
  await waitFor(() => expect((screen.getByRole("button", { name: "삭제 대상 상세 더 불러오기" }) as HTMLButtonElement).disabled).toBe(false));
  expect(read).toHaveBeenCalledTimes(1); expect(read.mock.calls[0]![0]).toEqual({ limit: 100 });
  fireEvent.click(screen.getByRole("button", { name: "삭제 대상 상세 더 불러오기" }));
  const acknowledgement = await screen.findByLabelText("위의 전체 삭제 범위를 확인했어요");
  expect(read).toHaveBeenCalledTimes(2); expect(read.mock.calls[1]![0]).toEqual({ limit: 100, cursor: "page2" });
  expect(screen.getByText(/2026-11-10.*100원/)).toBeDefined(); expect(screen.getByText(/2026-11-11.*50원/)).toBeDefined();
  expect(screen.queryByRole("button", { name: "삭제 대상 상세 더 불러오기" })).toBeNull();
  fireEvent.click(acknowledgement); fireEvent.click(screen.getByRole("button", { name: "삭제하기" }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce()); expect(remove).toHaveBeenCalledWith(preview);
});

it.each(["missing", "version", "deleted", "cursor-loop"])("fails closed when snapshot completeness is broken: %s", async reason => {
  const remove = vi.fn(), read = vi.fn(async () => ({
    items: reason === "missing" || reason === "cursor-loop" ? [] : [{ ...refund, ...(reason === "version" ? { version: 8 } : { deletedAt: at }) }],
    nextCursor: reason === "cursor-loop" ? "repeat" : null,
  }));
  show(<TransactionDeleteForm row={row} snapshots={[row]} accounts={[]} onPreview={async () => preview} onReadPage={read} onDelete={remove} onDeleted={noop} onClose={noop} />);
  fireEvent.click(await screen.findByRole("button", { name: "삭제 대상 상세 더 불러오기" }));
  if (reason === "cursor-loop") {
    await waitFor(() => expect((screen.getByRole("button", { name: "삭제 대상 상세 더 불러오기" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "삭제 대상 상세 더 불러오기" }));
  }
  await screen.findByRole("alert");
  expect(screen.queryByLabelText("위의 전체 삭제 범위를 확인했어요")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "삭제하기" })); expect(remove).not.toHaveBeenCalled();
});

it("rejects a stale selected row instead of fetching and adopting its newer version", async () => {
  const read = vi.fn(), remove = vi.fn();
  show(<TransactionDeleteForm row={row} snapshots={[]} accounts={[]} onPreview={async () => ({ ...preview, transactions: [{ id, expectedVersion: 4 }] })} onReadPage={read} onDelete={remove} onDeleted={noop} onClose={noop} />);
  await screen.findByRole("alert");
  expect(read).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "삭제 대상 상세 더 불러오기" })).toBeNull();
});

it("preserves the acknowledged delete scope on conflict and never replays a blocked write", async () => {
  const remove = vi.fn(async () => { throw new ApiClientError(buildApiError({ code: "LEDGER_VERSION_CONFLICT", retryable: false })); });
  show(<TransactionDeleteForm row={row} snapshots={[refund]} accounts={[]} onPreview={async () => preview} onReadPage={async () => ({ items: [], nextCursor: null })} onDelete={remove} onDeleted={noop} onClose={noop} />);
  fireEvent.click(await screen.findByLabelText("위의 전체 삭제 범위를 확인했어요"));
  fireEvent.click(screen.getByRole("button", { name: "삭제하기" })); await screen.findByRole("alert");
  expect(screen.getByText(/다른 화면/)).toBeDefined();
  expect((screen.getByLabelText("위의 전체 삭제 범위를 확인했어요") as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "삭제하기" })); expect(remove).toHaveBeenCalledOnce();
  expect(screen.getByText(/확인할 지출/)).toBeDefined();
});

it("shows the server restore deadline, restores a whole batch and refreshes private ledger queries", async () => {
  let restored = false;
  const requests = api(async request => request.method === "POST" ? (restored = true, Response.json({ ...batch, version: 2, restoredAt: at, transactions: [row, refund] })) : trashRead(request, { ...batch, restoreUntil: "2000-01-01T00:00:00.000Z" }, restored));
  // A client clock must not override the server's eligibility decision, including clock skew.
  const client = new QueryClient(), invalidated = vi.spyOn(client, "invalidateQueries");
  show(<TransactionTrashPage />, client);
  fireEvent.click(await screen.findByRole("button", { name: "복구 범위 확인" }));
  const dialog = screen.getByRole("dialog");
  expect(await within(dialog).findByText(/2000.*UTC/)).toBeDefined();
  expect(within(dialog).getByText(/새 거래를 만들지/)).toBeDefined();
  fireEvent.click(within(dialog).getByRole("button", { name: "전체 묶음 복구" }));
  expect(requests.filter(r => r.method === "POST")).toHaveLength(0);
  fireEvent.click(within(dialog).getByLabelText("위의 전체 복구 범위를 확인했어요"));
  fireEvent.click(within(dialog).getByRole("button", { name: "전체 묶음 복구" }));
  await screen.findByText(/원래 기록과 연결을 함께 복구/);
  expect(invalidated).toHaveBeenCalledWith({ queryKey: ["ledger", id] });
  await screen.findByText("지금 복구 가능한 기록이 없어요.");
  const writes = requests.filter(r => r.method === "POST");
  expect(writes).toHaveLength(1); expect(await writes[0]!.json()).toEqual({ expectedVersion: 1 });
  expect(new URL(writes[0]!.url).pathname).toBe(`/api/transaction-trash/${batchId}/restore`);
  for (const request of requests) expect(request.headers.get("X-Account-Book-User")).toBe(id);
});

it.each(["conflict", "lost-response"])("preserves restore acknowledgement and blocks automatic retries after %s", async failure => {
  const requests = api(async request => {
    if (request.method === "POST") {
      if (failure === "lost-response") throw new Error("private network detail");
      return Response.json(buildApiError({ code: "LEDGER_VERSION_CONFLICT", retryable: false }), { status: 409 });
    }
    return trashRead(request);
  });
  show(<TransactionTrashPage />);
  fireEvent.click(await screen.findByRole("button", { name: "복구 범위 확인" }));
  fireEvent.click(await screen.findByLabelText("위의 전체 복구 범위를 확인했어요"));
  fireEvent.click(screen.getByRole("button", { name: "전체 묶음 복구" }));
  const alert = await screen.findByRole("alert"); expect(alert.textContent).not.toContain("private network detail");
  expect((screen.getByLabelText("위의 전체 복구 범위를 확인했어요") as HTMLInputElement).checked).toBe(true);
  expect((screen.getByRole("button", { name: "전체 묶음 복구" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "전체 묶음 복구" }));
  expect(requests.filter(r => r.method === "POST")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "닫고 목록 확인" })).toBeDefined();
});

it("requests a single summary page at a time, detects repeated cursors and fetches detail only on selection", async () => {
  const requests = api(async request => new URL(request.url).pathname.endsWith(batchId) ? Response.json(batch) : Response.json({ items: [summary], nextCursor: other }));
  show(<TransactionTrashPage />);
  await screen.findByRole("button", { name: "복구 범위 확인" });
  expect(requests).toHaveLength(1);
  expect(new URL(requests[0]!.url).search).toBe("?limit=20");
  expect(screen.queryByText(/합성 구매/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));
  await screen.findByText(/페이지 정보가 반복/);
  expect(requests).toHaveLength(2); expect(new URL(requests[1]!.url).searchParams.get("cursor")).toBe(other);
  expect((screen.getByRole("button", { name: "다음 페이지" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "복구 범위 확인" }));
  await screen.findByLabelText("위의 전체 복구 범위를 확인했어요");
  expect(requests).toHaveLength(3); expect(new URL(requests[2]!.url).pathname).toBe(`/api/transaction-trash/${batchId}`);
});

it("routes restore session expiry through the owner's private mutation boundary", async () => {
  api(async request => request.method === "POST" ? Response.json(buildApiError({ code: "AUTH_SESSION_EXPIRED", retryable: false }), { status: 401 }) : trashRead(request));
  const expired = vi.fn(); show(<TransactionTrashPage />, createPrivateClient(expired));
  fireEvent.click(await screen.findByRole("button", { name: "복구 범위 확인" }));
  fireEvent.click(await screen.findByLabelText("위의 전체 복구 범위를 확인했어요"));
  fireEvent.click(screen.getByRole("button", { name: "전체 묶음 복구" }));
  await waitFor(() => expect(expired).toHaveBeenCalledOnce());
  expect(screen.queryByText(/원래 기록과 연결을 함께 복구/)).toBeNull();
});

it("discards the selected restore batch when the authenticated owner workspace remounts", async () => {
  api(async request => trashRead(request));
  const client = new QueryClient();
  const view = show(<TransactionTrashPage key={id} />, client);
  fireEvent.click(await screen.findByRole("button", { name: "복구 범위 확인" }));
  fireEvent.click(await screen.findByLabelText("위의 전체 복구 범위를 확인했어요"));
  state.user = other;
  const requests = api(async () => Response.json({ items: [], nextCursor: null }));
  view.rerender(<QueryClientProvider client={client}><TransactionTrashPage key={other} /></QueryClientProvider>);
  await screen.findByText("지금 복구 가능한 기록이 없어요.");
  expect(screen.queryByRole("dialog")).toBeNull(); expect(screen.queryByText(/합성 구매/)).toBeNull();
  expect(requests).toHaveLength(1); expect(requests[0]!.headers.get("X-Account-Book-User")).toBe(other);
});

it("fails closed if selected summary and fetched detail no longer have the same version", async () => {
  const requests = api(async request => new URL(request.url).pathname.endsWith(batchId)
    ? Response.json({ ...batch, version: 2 }) : Response.json({ items: [summary], nextCursor: null }));
  show(<TransactionTrashPage />);
  fireEvent.click(await screen.findByRole("button", { name: "복구 범위 확인" }));
  await screen.findByText(/복구 범위가 바뀌었거나/);
  expect(screen.queryByLabelText("위의 전체 복구 범위를 확인했어요")).toBeNull();
  expect(screen.queryByRole("button", { name: "전체 묶음 복구" })).toBeNull();
  expect(requests.filter(request => request.method === "POST")).toHaveLength(0);
});
