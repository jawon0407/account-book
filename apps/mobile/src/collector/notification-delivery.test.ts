import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationDelivery, type NotificationEvent } from "./notification-delivery";

const id = "d177ca11-8268-44ec-9b5e-b5c5d39b412c";
const event: NotificationEvent = { eventId: id, sourceApp: "com.android.shell", parserVersion: "kb-v1",
  direction: "expense", amount: 19800, counterpartyName: "시험 상점", localTime: "11/02 12:30",
  receivedAt: 1793590200000, timeNeedsReview: true };
function fixture() {
  let current = true;
  const port = { pending: vi.fn(async (): Promise<unknown> => [event]), acknowledge: vi.fn(async () => true) };
  return { port, delivery: new NotificationDelivery(port, 7, () => current), stop: () => { current = false; } };
}
afterEach(() => vi.useRealTimers());
describe("bounded notification handoff", () => {
  it("keeps native identity through rereads and acknowledges only an observed event", async () => {
    const f = fixture();
    await expect(f.delivery.acknowledge(id)).resolves.toBe(false);
    expect(f.port.acknowledge).not.toHaveBeenCalled();
    expect(await f.delivery.read()).toEqual([event]);
    expect(await f.delivery.read()).toEqual([event]);
    expect(f.port.pending).toHaveBeenCalledWith(7);
    await expect(f.delivery.acknowledge(id)).resolves.toBe(true);
    expect(f.port.acknowledge).toHaveBeenCalledWith(7, id);
    await expect(f.delivery.acknowledge(id)).resolves.toBe(false);
  });
  it("delivers a cash event with no counterparty without inventing a name", async () => {
    const f = fixture(); f.port.pending.mockResolvedValue([{...event,counterpartyName:null}]);
    await expect(f.delivery.read()).resolves.toEqual([{...event,counterpartyName:null}]);
  });
  it.each([
    [{ ...event, eventId: "not-a-uuid" }], [{ ...event, eventId: "d177ca11-8268-14ec-9b5e-b5c5d39b412c" }],
    [{ ...event, rawText: "PRIVATE" }], [{ ...event, accountHint: "1234" }],
    [{ ...event, sourceApp: "com.kbstar.kbbank" }], [{ ...event, amount: 0 }],
    [{ ...event, receivedAt: Number.MAX_SAFE_INTEGER + 1 }], [event, event], Array(33).fill(event),
  ])("rejects malformed, live-source or oversized batches without acknowledging", async (batch) => {
    const f = fixture(); f.port.pending.mockResolvedValue(batch);
    await expect(f.delivery.read()).rejects.toThrow("DELIVERY_UNAVAILABLE");
    expect(f.port.acknowledge).not.toHaveBeenCalled();
  });
  it("discards a late read across stop/account boundaries", async () => {
    const f = fixture(); let finish!: (value: unknown) => void;
    f.port.pending.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const pending = f.delivery.read(); f.stop(); finish([event]);
    await expect(pending).rejects.toThrow("DELIVERY_UNAVAILABLE");
    await expect(f.delivery.acknowledge(id)).rejects.toThrow("DELIVERY_UNAVAILABLE");
    expect(f.port.acknowledge).not.toHaveBeenCalled();
  });
  it("does not report a late acknowledgement as success in another session", async () => {
    const f = fixture(); await f.delivery.read(); let finish!: (value: boolean) => void;
    f.port.acknowledge.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const pending = f.delivery.acknowledge(id); f.stop(); finish(true);
    await expect(pending).rejects.toThrow("DELIVERY_UNAVAILABLE");
  });
  it("bounds a stalled bridge and does not expose its private error", async () => {
    vi.useFakeTimers(); const f = fixture();
    f.port.pending.mockImplementationOnce(() => new Promise(() => {}));
    const pending = expect(f.delivery.read()).rejects.toThrow("DELIVERY_UNAVAILABLE");
    await vi.advanceTimersByTimeAsync(2500); await pending;
    f.port.pending.mockRejectedValue(new Error("PRIVATE raw content"));
    await expect(f.delivery.read()).rejects.toThrow(/^DELIVERY_UNAVAILABLE$/);
  });
});
