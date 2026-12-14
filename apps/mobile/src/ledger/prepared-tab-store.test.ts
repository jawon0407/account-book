import { afterEach, expect, it, vi } from "vitest";
import { preparedTabsFor, TAB_FRESH_MS } from "./prepared-tab-store";

afterEach(() => { vi.useRealTimers(); });
it("times out an unresolved read and ignores its late result after a retry", async () => {
  vi.useFakeTimers();
  const store = preparedTabsFor({});
  let finish!: (value: number) => void;
  const slow = store.load("analysis", () => new Promise<number>(r => { finish = r; }));
  const timedOut = expect(slow).rejects.toThrow("timed out");
  await vi.advanceTimersByTimeAsync(15_000);
  await timedOut;
  expect(store.peek("analysis")).toBeUndefined();
  await store.load("analysis", async () => 3);
  finish(1);
  await Promise.resolve();
  expect(store.peek("analysis")).toBe(3);
});
it("shares pending requests and returns completed data synchronously only in the same session and freshness window", async () => {
  vi.useFakeTimers();
  const session = {}, store = preparedTabsFor(session);
  const loader = vi.fn(async () => "complete");
  await Promise.all([store.load("home", loader), store.load("home", loader)]);
  expect(loader).toHaveBeenCalledTimes(1);
  expect(preparedTabsFor(session).peek("home")).toBe("complete");
  expect(preparedTabsFor({}).peek("home")).toBeUndefined();
  vi.advanceTimersByTime(TAB_FRESH_MS);
  expect(store.peek("home")).toBeUndefined();
});
it("cannot resurrect an invalidated pending read, or cache errors instead of retrying", async () => {
  const store = preparedTabsFor({});
  let finish!: (v: number) => void;
  const old = store.load("ledger", () => new Promise<number>(r => { finish = r; }));
  const version = store.version();
  store.invalidate();
  expect(store.version()).toBeGreaterThan(version);
  await expect(store.load("ledger", async () => { throw Error("offline"); })).rejects.toThrow();
  await store.load("ledger", async () => 2);
  finish(1);
  await old;
  expect(store.peek("ledger")).toBe(2);
});
