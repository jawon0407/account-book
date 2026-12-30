// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ky, { type KyInstance } from "ky";
import { buildApiError, type Account, type Category, type OpeningBaseline } from "@account-book/contracts";
import { createLedgerApi, type LedgerApi } from "./api.js";
import { ClassificationRulesPage } from "./classification-rules-page.js";
import { SourceMappingForm, SourceMappingsPage } from "./source-mappings-page.js";
import { NotificationReviewsPage } from "./notification-reviews-page.js";
import { TransactionFilters } from "./transactions/transaction-filters.js";
import { createPrivateClient } from "./session-cache.js";
import { OpeningBalanceForm } from "./opening-balance-dialog.js";
import { LedgerSummaryPage } from "./ledger-summary-page.js";
const state = vi.hoisted(() => ({ api: null as LedgerApi | null, http: null as KyInstance | null }));
vi.mock("./session.js", () => ({ useLedgerApi: () => state.api!, useLedgerUser: () => "11111111-1111-4111-8111-111111111111" }));
vi.mock("./transactions/api.js", async importOriginal => {
  const actual = await importOriginal<typeof import("./transactions/api.js")>();
  return { ...actual, createTransactionsApi: (_http: unknown, user: string) => actual.createTransactionsApi(state.http!, user) };
});
const id = "11111111-1111-4111-8111-111111111111", other = "22222222-2222-4222-8222-222222222222", at = "2026-11-11T00:00:00.000Z";
const account: Account = { id, name: "생활비", kind: "bank", currentBalanceKrw: 0, version: 1, createdAt: at, updatedAt: at, archivedAt: null };
const category: Category = { id, name: "식비", kind: "expense", sortOrder: 0, version: 1, createdAt: at, updatedAt: at, archivedAt: null };
const transaction = { id: other, accountId: id, categoryId: id, kind: "expense", counterpartyName: "합성 상점", amountKrw: 4500, occurredOn: "2026-11-11", time: { occurredOn: "2026-11-11", occurredAt: null, precision: "day", source: "legacy_date", sourceTimeZone: null, ledgerTimeZone: null }, memo: null, transferId: null, deletedAt: null, version: 7, createdAt: at, updatedAt: at };
const mapping = { id, sourceApp: "com.kbstar.kbbank", parserVersion: "kb-v1", accountSuffix: "1234", accountId: id, enabled: false, version: 2, updatedAt: at };
const review = { id, version: 5, state: "pending", proposed: { type: "expense", amountKrw: 4500, counterpartyName: "합성 상점", accountId: id, accountResolution: "matched", time: transaction.time }, possible: [transaction] };
const baseline: OpeningBaseline = { accountId: id, version: 3, amountKrw: 100, referenceAt: "2026-11-10T04:15:12.345Z", referenceOn: "2026-11-10", timeZone: "Asia/Seoul", calculatedAt: at, recordedNetChangeKrw: 20, recordedBalanceKrw: 120, uncertainTransactionCount: 0, estimatedTransactionCount: 0, legacyOpeningBalance: false };
const totals = { count: 100, incomeKrw: 70000, expenseKrw: 100000, netChangeKrw: -30000, transferInKrw: 10000, transferOutKrw: 10000, linkedReturnKrw: 20000, compensationKrw: 500, incomeExcludingTransfersAndReturnsKrw: 40000, expenseExcludingTransfersKrw: 90000, netConsumptionKrw: 70000, uncertainTimeCount: 1 };
const clients: QueryClient[] = [];
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterEach(() => { cleanup(); clients.forEach(c => c.clear()); clients.length = 0; });
function setup(handler?: (request: Request) => Promise<Response | undefined>) {
  const requests: Request[] = [];
  state.http = ky.create({ prefix: "https://ledger.test/api", fetch: async input => {
    const request = (input as Request).clone(); requests.push(request.clone());
    const override = await handler?.(request); if (override) return override;
    const path = new URL(request.url).pathname;
    if (path.endsWith("/profile")) return Response.json({ id, nickname: null, avatarObjectKey: null, signupProvider: "email", role: "member", ledgerTimeZone: "Asia/Seoul", version: 1, createdAt: at, updatedAt: at });
    return Response.json(path.endsWith("/auth/csrf") ? { csrfToken: "csrf" } : path.endsWith("/accounts") ? { items: [account] } : path.endsWith("/categories") ? { items: [category] } : path.endsWith("/source-mappings") ? { items: [mapping] } : path.endsWith("/transactions") ? { items: [transaction], nextCursor: null } : path.endsWith("/notification-reviews") ? { items: [review], nextCursor: null } : { items: [] });
  } });
  state.api = createLedgerApi(state.http, id);
  return requests;
}
function show(element: React.ReactNode, client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
  clients.push(client); return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}
it("applies multi account/category selection only on submit and clears all filters", () => {
  const apply = vi.fn();
  show(<TransactionFilters accounts={[account, { ...account, id: other, name: "저축" }]} categories={[category]} onApply={apply} timeZone="Asia/Seoul" />);
  fireEvent.click(screen.getByLabelText("생활비")); fireEvent.click(screen.getByLabelText("저축")); fireEvent.click(screen.getByLabelText("식비"));
  expect(apply).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("기간"), { target: { value: "week" } });
  fireEvent.change(screen.getByLabelText("기준 날짜"), { target: { value: "2026-11-11" } });
  fireEvent.submit(screen.getByRole("form"));
  expect(apply).toHaveBeenLastCalledWith({ accountIds: [id, other], categoryIds: [id], from: "2026-11-09", to: "2026-11-15" });
  fireEvent.click(screen.getByRole("button", { name: "필터 초기화" }));
  expect(apply).toHaveBeenLastCalledWith({});
  expect((screen.getByLabelText("생활비") as HTMLInputElement).checked).toBe(false);
});
it("preserves the mapping draft on a stale save and requires fresh list before retry", async () => {
  const requests = setup(async request => request.method === "PATCH" ? Response.json(buildApiError({ code: "LEDGER_VERSION_CONFLICT", retryable: false }), { status: 409 }) : undefined);
  show(<SourceMappingsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "연결 수정" }));
  fireEvent.change(screen.getByLabelText("알림에 표시된 계좌 끝 3~4자리 (선택)"), { target: { value: "5678" } });
  fireEvent.submit(screen.getByRole("form"));
  await screen.findByRole("alert");
  expect((screen.getByLabelText("알림에 표시된 계좌 끝 3~4자리 (선택)") as HTMLInputElement).value).toBe("5678");
  expect((screen.getByRole("button", { name: "연결 저장" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.submit(screen.getByRole("form"));
  const writes = requests.filter(r => r.method === "PATCH");
  expect(writes).toHaveLength(1);
  expect(await writes[0]!.json()).toMatchObject({ expectedVersion: 2, accountSuffix: "5678" });
  fireEvent.click(screen.getByRole("button", { name: "닫고 목록 확인" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
it("locks retired mapping identity while letting the user turn it off", async () => {
  const save = vi.fn(async () => undefined), noop = () => undefined;
  const initial = {
    id, expectedVersion: 2, sourceApp: "com.kakao.talk",
    parserVersion: "financial-message-v1" as const, accountSuffix: "1234",
    accountId: id, enabled: true,
  };
  show(<SourceMappingForm initial={initial} accounts={[account]} onSave={save}
    onSaved={noop} onClose={noop} onPending={noop} />);
  expect((screen.getByLabelText("알림을 보낸 앱 패키지") as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "연결 저장" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByLabelText("이 연결 사용"));
  fireEvent.submit(screen.getByRole("form"));
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ ...initial, enabled: false }));
});

it("clears the synthetic-only option when leaving the synthetic source", () => {
  const noop = () => undefined;
  show(<SourceMappingForm initial={{
    id, expectedVersion: 0, sourceApp: "com.android.shell",
    parserVersion: "financial-message-v1", accountSuffix: null, accountId: id, enabled: false,
  }} accounts={[account]} onSave={async () => undefined} onSaved={noop} onClose={noop} onPending={noop} />);
  expect(screen.getByRole("option", { name: "합성 검수 전용 형식" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("알림을 보낸 앱 패키지"), { target: { value: "com.kbstar.kbbank" } });
  expect(screen.queryByRole("option", { name: "합성 검수 전용 형식" })).toBeNull();
  expect((screen.getByLabelText("알림 판독 형식") as HTMLSelectElement).value).toBe("kb-v1");
});
it("starts rules disabled, previews without saving, and drops stale preview text after editing", async () => {
  const requests = setup(async request => new URL(request.url).pathname.endsWith("/preview") ? Response.json({ categoryId: id, matchedRuleIds: [id], outcome: "matched" }) : undefined);
  show(<ClassificationRulesPage />);
  await waitFor(() => expect((screen.getByRole("button", { name: "새 규칙 만들기" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "새 규칙 만들기" }));
  expect((screen.getByLabelText("앞으로 들어오는 거래에 사용") as HTMLInputElement).checked).toBe(false);
  fireEvent.change(screen.getByLabelText("규칙 이름"), { target: { value: "점심" } });
  fireEvent.change(screen.getByLabelText("정확한 거래 상대명 / 별칭 (한 줄에 하나)"), { target: { value: "합성 상점" } });
  fireEvent.change(screen.getByLabelText("지정할 카테고리"), { target: { value: id } });
  fireEvent.click(screen.getByRole("button", { name: "켜짐 가정 미리보기" }));
  fireEvent.click(await screen.findByRole("button", { name: "이 거래 선택" }));
  await screen.findByText(/선택한 거래는 변경하지 않았어요/);
  expect(requests.filter(r => r.method === "PATCH")).toHaveLength(0);
  const preview = requests.find(r => new URL(r.url).pathname.endsWith("/preview"))!;
  expect(await preview.json()).toMatchObject({ rule: { enabled: true, expectedVersion: 0 }, transactionId: other });
  fireEvent.change(screen.getByLabelText("규칙 이름"), { target: { value: "저녁" } });
  expect(screen.queryByText(/선택한 거래는 변경하지 않았어요/)).toBeNull();
});
it("links the displayed candidate and target snapshots without any separate or unlink action", async () => {
  let linked = false;
  const requests = setup(async request => {
    const path = new URL(request.url).pathname;
    if (request.method === "PATCH") { linked = true; return Response.json({ id, receipt: { eventId: id, transactionId: other, status: "linked", timeNeedsReview: false } }); }
    if (linked && path.endsWith("/notification-reviews")) return Response.json({ items: [], nextCursor: null });
    return undefined;
  });
  show(<NotificationReviewsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "이 거래와 같아요" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByText(/합계에도 더하지/)).toBeDefined();
  fireEvent.click(within(dialog).getByRole("button", { name: "같은 거래로 연결" }));
  await screen.findByText(/새 거래는 만들지 않았어요/);
  const writes = requests.filter(r => r.method === "PATCH");
  expect(writes).toHaveLength(1);
  expect(await writes[0]!.json()).toEqual({ action: "same", expectedVersion: 5, transactionId: other, transactionVersion: 7 });
  expect(screen.queryByRole("button", { name: /별개|연결 해제|거래 추가/ })).toBeNull();
});
it("routes settings session expiry through the private mutation cache", async () => {
  setup(async request => request.method === "PATCH" ? Response.json(buildApiError({ code: "AUTH_SESSION_EXPIRED", retryable: false }), { status: 401 }) : undefined);
  const expired = vi.fn(); show(<SourceMappingsPage />, createPrivateClient(expired));
  fireEvent.click(await screen.findByRole("button", { name: "연결 수정" }));
  fireEvent.submit(screen.getByRole("form"));
  await waitFor(() => expect(expired).toHaveBeenCalledOnce());
  expect(screen.queryByText(/연결을 저장했어요/)).toBeNull();
});
it("saves zero without truncating the reference and clears the baseline explicitly", async () => {
  const save = vi.fn(async () => undefined), saved = vi.fn();
  show(<OpeningBalanceForm initial={baseline} account={account} defaultTimeZone="Asia/Seoul" onSave={save} onSaved={saved} onClose={() => undefined} onPending={() => undefined} />);
  fireEvent.change(screen.getByLabelText("시작 잔액 금액 (원)"), { target: { value: "0" } });
  fireEvent.submit(screen.getByRole("form"));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(save).toHaveBeenLastCalledWith({ amountKrw: 0, referenceAt: "2026-11-10T04:15:12.345Z", timeZone: "Asia/Seoul", expectedVersion: 3 });
  fireEvent.click(screen.getByLabelText("시작 잔액 설정"));
  fireEvent.submit(screen.getByRole("form"));
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
  expect(save).toHaveBeenLastCalledWith({ amountKrw: null, referenceAt: null, timeZone: null, expectedVersion: 3 });
});
it("distinguishes unset from uncertain balance and prevents legacy double-counting", () => {
  const save = vi.fn();
  show(<OpeningBalanceForm initial={{ ...baseline, recordedBalanceKrw: null, uncertainTransactionCount: 2, legacyOpeningBalance: true }} account={account} defaultTimeZone="Asia/Seoul" onSave={save} onSaved={() => undefined} onClose={() => undefined} onPending={() => undefined} />);
  expect(screen.getByText("계산 보류 · 거래 시각 확인 필요")).toBeDefined();
  expect(screen.getByText(/중복 적용을 막기 위해/)).toBeDefined();
  expect(screen.queryByRole("button", { name: "시작 잔액 저장" })).toBeNull();
  fireEvent.submit(screen.getByRole("form")); expect(save).not.toHaveBeenCalled();
});
it("shows server totals beyond the loaded transaction page and falls back from too many buckets", async () => {
  const requests = setup(async request => {
    const url = new URL(request.url);
    if (!url.pathname.endsWith("/ledger-summary")) return undefined;
    return url.searchParams.get("groupBy") === "day"
      ? Response.json(buildApiError({ code: "LEDGER_VALIDATION_FAILED", retryable: false }), { status: 400 })
      : Response.json({ groupBy: "none", totals, buckets: [] });
  });
  show(<LedgerSummaryPage />);
  await screen.findByText("선택 조건에 맞는 원장 100건");
  expect(screen.getByText("-30,000원")).toBeDefined();
  expect(screen.getByText("90,000원")).toBeDefined();
  expect(screen.getByText("40,000원")).toBeDefined();
  expect(screen.getByText("소비순액").nextElementSibling?.textContent).toBe("70,000원");
  expect(screen.getByText(/시각 미상·추정/)).toBeDefined();
  expect(screen.queryByLabelText("종류 필터")).toBeNull();
  fireEvent.click(screen.getByLabelText("생활비"));
  fireEvent.submit(screen.getByRole("form"));
  await waitFor(() => expect(requests.some(r => r.url.includes("accountIds="))).toBe(true));
  fireEvent.change(screen.getByLabelText("묶음 기준"), { target: { value: "day" } });
  await screen.findByText(/기간을 좁히거나 총계만/);
  fireEvent.click(screen.getByRole("button", { name: "같은 조건으로 총계만 조회" }));
  await screen.findByText("선택 조건에 맞는 원장 100건");
  const summaryRequests = requests.filter(r => r.url.includes("/ledger-summary?"));
  expect(new URL(summaryRequests.at(-1)!.url).searchParams.get("accountIds")).toBe(id);
  expect(requests.some(r => new URL(r.url).pathname.endsWith("/transactions"))).toBe(false);
});
it("displays negative refund-period consumption separately in totals and month buckets", async () => {
  const refunded = { ...totals, count: 1, incomeKrw: 250, expenseKrw: 0, netChangeKrw: 250, transferInKrw: 0, transferOutKrw: 0, linkedReturnKrw: 200, compensationKrw: 50, incomeExcludingTransfersAndReturnsKrw: 50, expenseExcludingTransfersKrw: 0, netConsumptionKrw: -200, uncertainTimeCount: 0 };
  setup(async request => {
    const url = new URL(request.url);
    if (!url.pathname.endsWith("/ledger-summary")) return undefined;
    const groupBy = url.searchParams.get("groupBy");
    return Response.json({ groupBy, totals: refunded, buckets: groupBy === "month" ? [{ key: "2026-11", totals: refunded }] : [] });
  });
  show(<LedgerSummaryPage />);
  await screen.findByText("선택 조건에 맞는 원장 1건");
  expect(screen.getByText("소비순액").nextElementSibling?.textContent).toBe("-200원");
  expect(screen.getByText("순변동").nextElementSibling?.textContent).toBe("250원");
  fireEvent.change(screen.getByLabelText("묶음 기준"), { target: { value: "month" } });
  const month = await screen.findByRole("rowheader", { name: "2026-11" });
  expect(screen.getByRole("columnheader", { name: "소비순액" })).toBeDefined();
  expect(within(month.parentElement!).getByText("-200원")).toBeDefined();
});
