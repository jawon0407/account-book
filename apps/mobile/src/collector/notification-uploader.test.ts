import { expect, it, vi } from "vitest";
import { NotificationDelivery } from "./notification-delivery";
import { NotificationUploader } from "./notification-uploader";
import { ClientError } from "../api/client-error";

const id = "11111111-1111-4111-8111-111111111111";
const event = {
  eventId: id,
  sourceApp: "com.android.shell",
  parserVersion: "kb-v1",
  direction: "expense",
  amount: 2000,
  counterpartyName: "Synthetic Shop",
  localTime: "11/02 10:00",
  receivedAt: 1793581200000,
  timeNeedsReview: true,
};
const receipt = {
  eventId: id,
  transactionId: "22222222-2222-4222-8222-222222222222",
  timeNeedsReview: true,
};
function fixture() {
  let current = true;
  const native = {
    pending: vi.fn(async () => [event]),
    acknowledge: vi.fn(async () => true),
  };
  const delivery = new NotificationDelivery(native, 1, () => current);
  const api = {
    createNotification: vi.fn(async () => receipt),
    notificationReceipt: vi.fn(async () => receipt),
  };
  const uploader = new NotificationUploader(api);
  const send = () =>
    uploader.sendOne(
      delivery,
      { collectorVersion: 2, consentVersion: 3 },
      () => current,
    );
  return {
    native,
    api,
    send,
    stop: () => {
      current = false;
    },
  };
}
it("sends one normalized event and removes it only after exact committed receipt", async () => {
  const f = fixture();
  expect(await f.send()).toBe("saved");
  expect(f.api.createNotification).toHaveBeenCalledWith(
    {
      eventId: id,
      sourceApp: "com.android.shell",
      parserVersion: "kb-v1",
      type: "expense",
      amountKrw: 2000,
      counterpartyName: "Synthetic Shop",
      receivedAt: "2026-11-02T01:00:00.000Z",
      collectorVersion: 2,
      consentVersion: 3,
    },
    expect.any(Function),
  );
  expect(f.native.acknowledge).toHaveBeenCalledWith(1, id);
  expect(f.api.notificationReceipt).not.toHaveBeenCalled();
});
it("sends explicit transaction time across midnight and accepts a confirmed receipt", async () => {
  const f = fixture();
  f.native.pending.mockResolvedValueOnce([{ ...event, localTime: "2026/11/01 23:58" }]);
  f.api.createNotification.mockResolvedValueOnce({ ...receipt, timeNeedsReview: false });
  expect(await f.send()).toBe("saved");
  expect(f.api.createNotification).toHaveBeenCalledWith(expect.objectContaining({
    transactionTime: { occurredAt: "2026-11-01T14:58:00.000Z", precision: "minute", sourceTimeZone: "Asia/Seoul" },
  }), expect.any(Function));
  expect(f.native.acknowledge).toHaveBeenCalledOnce();
});
it.each(["", "2026/02/29 10:00", "2026/11/03 10:00", "12/31 23:59"])("keeps uncertain time %s as receipt-time evidence", async localTime => {
  const f = fixture(); f.native.pending.mockResolvedValueOnce([{ ...event, localTime }]);
  expect(await f.send()).toBe("saved");
  expect(f.api.createNotification).toHaveBeenCalledWith(expect.not.objectContaining({ transactionTime: expect.anything() }), expect.any(Function));
});
it("checks one receipt after lost response and never repeats POST", async () => {
  const f = fixture();
  f.api.createNotification.mockRejectedValueOnce(new ClientError("NETWORK"));
  expect(await f.send()).toBe("saved");
  expect(f.api.createNotification).toHaveBeenCalledTimes(1);
  expect(f.api.notificationReceipt).toHaveBeenCalledWith(
    id,
    expect.any(Function),
  );
  expect(f.native.acknowledge).toHaveBeenCalledOnce();
});
it.each([401, 403, 409, 429])(
  "does not query or acknowledge definitive rejection %s",
  async (status) => {
    const f = fixture();
    f.api.createNotification.mockRejectedValueOnce(
      new ClientError("LEDGER_SERVICE_UNAVAILABLE", status),
    );
    expect(await f.send()).toBe("unconfirmed");
    expect(f.api.notificationReceipt).not.toHaveBeenCalled();
    expect(f.native.acknowledge).not.toHaveBeenCalled();
  },
);
it("keeps uncertainty when POST and result lookup fail", async () => {
  const f = fixture();
  f.api.createNotification.mockRejectedValueOnce(new ClientError("NETWORK"));
  f.api.notificationReceipt.mockRejectedValueOnce(
    new ClientError("LEDGER_NOT_FOUND", 404),
  );
  expect(await f.send()).toBe("unconfirmed");
  expect(f.native.acknowledge).not.toHaveBeenCalled();
});
it("rejects malformed or unrelated success without acknowledging", async () => {
  const f = fixture();
  f.api.createNotification.mockResolvedValueOnce({
    ...receipt,
    eventId: receipt.transactionId,
  });
  expect(await f.send()).toBe("unconfirmed");
  expect(f.native.acknowledge).not.toHaveBeenCalled();
});
it.each(["success", "failure"])(
  "drops in-flight %s after stop and is single flight",
  async (kind) => {
    const f = fixture();
    let finish!: (value: typeof receipt) => void, fail!: (error: Error) => void;
    f.api.createNotification.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          finish = resolve;
          fail = reject;
        }),
    );
    const pending = f.send();
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    expect(await f.send()).toBe("idle");
    f.stop();
    if (kind === "success") finish(receipt);
    else fail(new ClientError("NETWORK"));
    expect(await pending).toBe("stale");
    expect(f.api.notificationReceipt).not.toHaveBeenCalled();
    expect(f.native.acknowledge).not.toHaveBeenCalled();
  },
);
it("does not send anything after current scope disappears", async () => {
  const f = fixture();
  f.stop();
  expect(await f.send()).toBe("stale");
  expect(f.api.createNotification).not.toHaveBeenCalled();
});
it.each([
  ["LEDGER_TIME_SETUP_REQUIRED", "time-setup-required"],
  ["LEDGER_TIME_REVIEW_REQUIRED", "time-review-required"],
] as const)("returns explicit recovery for definitive POST %s without retry or acknowledgement", async (code, outcome) => {
  const f = fixture();
  f.api.createNotification.mockRejectedValueOnce(new ClientError(code, 409));
  expect(await f.send()).toBe(outcome);
  expect(f.api.createNotification).toHaveBeenCalledOnce();
  expect(f.api.notificationReceipt).not.toHaveBeenCalled();
  expect(f.native.acknowledge).not.toHaveBeenCalled();
});
it("does not call a lost POST definitively rejected because receipt lookup returns a timezone error", async () => {
  const f = fixture();
  f.api.createNotification.mockRejectedValueOnce(new ClientError("NETWORK"));
  f.api.notificationReceipt.mockRejectedValueOnce(new ClientError("LEDGER_TIME_SETUP_REQUIRED", 409));
  expect(await f.send()).toBe("unconfirmed");
  expect(f.api.createNotification).toHaveBeenCalledOnce();
  expect(f.native.acknowledge).not.toHaveBeenCalled();
});
