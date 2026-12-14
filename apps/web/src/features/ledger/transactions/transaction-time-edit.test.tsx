// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TransactionSchema } from "@account-book/contracts";
import { TransactionEditForm } from "./transaction-edit-form.js";

const at = "2026-10-16T06:53:00.000Z";
const row = TransactionSchema.parse({ id: "11111111-1111-4111-8111-111111111111", accountId: null, categoryId: null, transferId: null,
  kind: "expense", amountKrw: 20000, occurredOn: "2026-10-16", memo: null, version: 1, deletedAt: null, createdAt: at, updatedAt: at,
  time: { occurredOn: "2026-10-16", occurredAt: at, precision: "minute", source: "user", sourceTimeZone: null, ledgerTimeZone: "Asia/Seoul" } });
const noop = () => undefined;
afterEach(cleanup);
it("corrects an estimated clock without resending a stale ledger date", async () => {
  const save = vi.fn<(value: unknown) => Promise<void>>(async () => undefined);
  const estimated = TransactionSchema.parse({ ...row, time: { ...row.time!, source: "device_received" } });
  render(<TransactionEditForm row={estimated} accounts={[]} categories={[]} onSave={save} onSaved={noop} onClose={noop} />);
  fireEvent.click(screen.getByLabelText("실제 거래 시각 정정"));
  // 장부 날짜와 발생 지역 날짜가 다를 수 있으므로 기존 날짜를 묵시적으로 재사용하지 않는다.
  expect((screen.getByLabelText("발생 지역 날짜") as HTMLInputElement).value).toBe("");
  fireEvent.change(screen.getByLabelText("발생 지역 날짜"), { target: { value: "2026-10-15" } });
  fireEvent.change(screen.getByLabelText("발생 시각 (24시간)"), { target: { value: "23:58" } });
  fireEvent.change(screen.getByLabelText("발생 지역 시간대"), { target: { value: "Asia/Seoul" } });
  fireEvent.submit(screen.getByRole("form"));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0]?.[0]).toMatchObject({ expectedVersion: 1, time: { occurredAt: "2026-10-15T14:58:00.000Z", precision: "minute", sourceTimeZone: "Asia/Seoul" } });
  expect(save.mock.calls[0]?.[0]).not.toHaveProperty("occurredOn");
});
it("does not save an ambiguous daylight-saving clock", async () => {
  const save = vi.fn(async () => undefined);
  render(<TransactionEditForm row={row} accounts={[]} categories={[]} onSave={save} onSaved={noop} onClose={noop} />);
  fireEvent.click(screen.getByLabelText("실제 거래 시각 정정"));
  fireEvent.change(screen.getByLabelText("발생 지역 날짜"), { target: { value: "2026-11-01" } });
  fireEvent.change(screen.getByLabelText("발생 시각 (24시간)"), { target: { value: "01:30" } });
  fireEvent.change(screen.getByLabelText("발생 지역 시간대"), { target: { value: "America/New_York" } });
  fireEvent.submit(screen.getByRole("form"));
  expect(screen.getByRole("alert").textContent).toContain("시각");
  expect(save).not.toHaveBeenCalled();
});
it("preserves recorded time when changing only memo", async () => {
  const save = vi.fn<(value: unknown) => Promise<void>>(async () => undefined);
  render(<TransactionEditForm row={row} accounts={[]} categories={[]} onSave={save} onSaved={noop} onClose={noop} />);
  expect((screen.getByLabelText("거래일") as HTMLInputElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("메모 (선택)"), { target: { value: "메모만" } });
  fireEvent.submit(screen.getByRole("form"));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0]?.[0]).not.toHaveProperty("time");
});
it("requires an explicit opt-in to clear time and correct its calendar date", async () => {
  const save = vi.fn<(value: unknown) => Promise<void>>(async () => undefined);
  render(<TransactionEditForm row={row} accounts={[]} categories={[]} onSave={save} onSaved={noop} onClose={noop} />);
  fireEvent.click(screen.getByLabelText("기록된 시각을 지우고 날짜만 지정"));
  expect((screen.getByLabelText("거래일") as HTMLInputElement).disabled).toBe(false);
  fireEvent.change(screen.getByLabelText("거래일"), { target: { value: "2026-10-17" } });
  fireEvent.submit(screen.getByRole("form"));
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ occurredOn: "2026-10-17", time: null, expectedVersion: 1 })));
});
it("reverting the clear choice also restores the original date", () => {
  render(<TransactionEditForm row={row} accounts={[]} categories={[]} onSave={async () => undefined} onSaved={noop} onClose={noop} />);
  fireEvent.click(screen.getByLabelText("기록된 시각을 지우고 날짜만 지정"));
  fireEvent.change(screen.getByLabelText("거래일"), { target: { value: "2026-10-17" } });
  fireEvent.click(screen.getByLabelText("기록된 시각을 지우고 날짜만 지정"));
  expect((screen.getByLabelText("거래일") as HTMLInputElement).value).toBe("2026-10-16");
});
