// @vitest-environment jsdom
import { createRequire } from "node:module";
import {
  act,
  createElement as h,
  type ComponentProps,
  type ReactNode,
} from "react";
import { afterEach, expect, it, vi } from "vitest";
import { LedgerFlow } from "./ledger-flow";
import { BenefitsNotice } from "./dashboard-panels";

// Keep the actual four-tab router and notice; replace only native APIs and unrelated screens.
const native = vi.hoisted(() => ({
  state: "active",
  reduced: true,
  app: new Set<(s: string) => void>(),
  preferences: new Set<(v: boolean) => void>(),
  animate: vi.fn(),
}));
vi.mock("react-native", async () => {
  const { createElement } = await import("react");
  const view = ({ children }: { children?: ReactNode }) =>
    createElement("div", null, children);
  return {
    View: view,
    Text: view,
    BackHandler: { addEventListener: () => ({ remove() {} }) },
    StyleSheet: { create: (o: unknown) => o },
    AppState: {
      get currentState() {
        return native.state;
      },
      addEventListener: (_: string, listener: (s: string) => void) => {
        native.app.add(listener);
        return { remove: () => native.app.delete(listener) };
      },
    },
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => native.reduced,
      addEventListener: (_: string, listener: (v: boolean) => void) => {
        native.preferences.add(listener);
        return { remove: () => native.preferences.delete(listener) };
      },
    },
    Animated: {
      View: view,
      Value: class {
        setValue() {}
        stopAnimation() {}
      },
      timing: () => ({ start: native.animate, stop() {} }),
    },
  };
});
vi.mock("./dashboard-home", () => ({
  HomeTab: () => h(BenefitsNotice, { title: "혜택 소식" }),
}));
vi.mock("./dashboard-analysis", () => ({
  AnalysisTab: () => h(BenefitsNotice, { title: "내 소비에 맞는 혜택" }),
}));
vi.mock("./dashboard-profile", () => ({ ProfileTab: () => null }));
vi.mock("./ledger-screen", () => ({ LedgerScreen: () => null }));
vi.mock("./collector-screen", () => ({ CollectorScreen: () => null }));
vi.mock("./manual-entry-screen", () => ({ ManualEntryScreen: () => null }));
vi.mock("./residence-screen", () => ({ ResidenceScreen: () => null }));
vi.mock("./form-controls", () => ({ Action: () => null }));
vi.mock("./dashboard-navigation", () => ({ DashboardNavigation: () => null }));
const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
  createRoot(host: HTMLElement): {
    render(n: ReactNode): void;
    unmount(): void;
  };
};
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  if (root) await act(() => root?.unmount());
  root = undefined;
  native.state = "active";
  native.reduced = true;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
async function mount(standalone = false) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "performance",
      "Date",
    ],
  });
  const host = document.createElement("div");
  root = createRoot(host);
  let state = {
    screen: "ledger",
    tab: "home",
    context: { ledgerTimeZone: "Asia/Seoul" },
  };
  const listeners = new Set<() => void>();
  const workspace = {
    load: async () => {},
    snapshot: () => state,
    subscribe: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  await act(async () =>
    root!.render(
      standalone
        ? h(BenefitsNotice, { title: "혜택 소식" })
        : h(LedgerFlow, {
            workspace,
            manager: {},
            enrollment: {},
            references: {},
          } as unknown as ComponentProps<typeof LedgerFlow>),
    ),
  );
  return {
    text: () => host.textContent,
    tab: (tab: string) =>
      act(() => {
        state = { ...state, tab };
        listeners.forEach((cb) => cb());
      }),
    app: (s: string) =>
      act(() => {
        native.state = s;
        native.app.forEach((cb) => cb(s));
      }),
    tick: (ms: number) => act(() => vi.advanceTimersByTime(ms)),
    unmount: () =>
      act(() => {
        root!.unmount();
        root = undefined;
      }),
  };
}
it("also rotates when used on its own and immediately respects a changed motion preference", async () => {
  native.reduced = false;
  const u = await mount(true);
  await u.tick(5000);
  expect(u.text()).toContain("2/3");
  expect(native.animate).toHaveBeenCalledTimes(1);
  await act(() => native.preferences.forEach((cb) => cb(true)));
  await u.tick(5000);
  expect(u.text()).toContain("3/3");
  expect(native.animate).toHaveBeenCalledTimes(1);
});
it("shows a single example, rotates at exactly 5s, and shares the remaining time with the other tab", async () => {
  const u = await mount();
  const copy = "추후 업데이트 될 예정입니다";
  expect(u.text()).toBe("혜택 소식예시 소식 1/3" + copy);
  await u.tick(4999);
  await u.tab("home");
  expect(u.text()).toContain("1/3");
  await u.tick(1);
  expect(u.text()).toContain("2/3");
  await u.tick(2500);
  await u.tab("analysis");
  expect(u.text()).toBe("내 소비에 맞는 혜택예시 소식 2/3" + copy);
  await u.tick(2499);
  expect(u.text()).toContain("2/3");
  await u.tick(1);
  expect(u.text()).toContain("3/3");
  await u.tick(5000);
  expect(u.text()).toContain("1/3");
  expect(native.animate).not.toHaveBeenCalled();
});
it("pauses off-tab or in background, resumes one clock, and removes timers and native listeners on exit", async () => {
  native.reduced = false;
  const u = await mount();
  await u.tick(1777);
  await u.app("background");
  expect(vi.getTimerCount()).toBe(0);
  await u.tick(24000);
  expect(u.text()).toContain("1/3");
  await u.app("active");
  await u.app("active");
  expect(vi.getTimerCount()).toBe(1);
  await u.tick(3223);
  expect(u.text()).toContain("2/3");
  expect(native.animate).toHaveBeenCalledTimes(1);
  await u.tick(1010);
  await u.tab("profile");
  expect(vi.getTimerCount()).toBe(0);
  await u.tick(13000);
  await u.tab("home");
  expect(u.text()).toContain("2/3");
  await u.tick(3990);
  expect(u.text()).toContain("3/3");
  await u.unmount();
  expect(vi.getTimerCount()).toBe(0);
  expect(native.app.size).toBe(0);
  expect(native.preferences.size).toBe(0);
  const reopened = await mount();
  expect(reopened.text()).toContain("1/3");
  expect(vi.getTimerCount()).toBe(1);
});
