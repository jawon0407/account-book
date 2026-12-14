// @vitest-environment jsdom
import { createRequire } from "node:module";
import { act, createElement as h, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import Index from "../../app/index";
import { EntryFlow } from "../auth/entry-flow";
import { SessionManager } from "../auth/session-manager";
import { createRuntime } from "../app-runtime";

const lifecycle = vi.hoisted(() => ({
  listeners: new Set<(state: "active" | "background") => void>(),
  move(state: "active" | "background") {
    for (const notify of this.listeners) notify(state);
  },
}));
vi.mock("../app-runtime", () => ({ createRuntime: vi.fn() }));
vi.mock("../platform/profile-photo", () => ({pickProfileImageUri: async () => null}));
vi.mock("../profile/device-profile", async (original) => ({
  ...await original<typeof import("../profile/device-profile")>(),
  pickProfilePhoto: async () => ({file:{uri:"content://fixture/synthetic"},extension:"png"}),
}));
const deviceValues = vi.hoisted(() => new Map<string,string>());
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key:string) => deviceValues.get(key) ?? null,
  setItemAsync: async (key:string,value:string) => {deviceValues.set(key,value);},
  deleteItemAsync: async (key:string) => {deviceValues.delete(key);},
}));
vi.mock("expo-file-system", () => ({ Directory: class {}, File: class {}, Paths:{document:"file:///device-private/"} }));
vi.mock("../platform/bill-reminders", () => ({
  billPort: null,
  requestBillDisplay: () => {
    throw Error("unexpected permission request");
  },
}));
vi.mock("expo-router", () => ({
  useRouter: () => ({ replace: () => {} }),
  useLocalSearchParams: () => ({}),
}));
vi.mock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.mock("expo-crypto", () => ({
  randomUUID: () => "33333333-3333-4333-8333-333333333333",
}));
vi.mock("../platform/notification-access", () => ({
  androidNotificationAccess: {},
  androidCapture: null,
  androidBackgroundCapture: null,
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children?: ReactNode }) =>
    h("div", null, children),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react-native", async () => {
  const { createElement: e } = await import("react");
  type Props = {
    children?: ReactNode;
    accessibilityRole?: string;
    accessibilityLabel?: string;
    accessibilityState?: { selected?: boolean };
    disabled?: boolean;
    onPress?(): void;
    value?: string;
    onChangeText?(s: string): void;
    visible?: boolean;
  };
  const box = ({ children }: Props) => e("div", null, children);
  const inert = () => ({ remove() {} });
  return {
    View: box,
    Text: box,
    ScrollView: box,
    KeyboardAvoidingView: box,
    FlatList: box,
    Switch: box,
    ActivityIndicator: box,
    Modal: (p: Props) => (p.visible ? box(p) : null),
    Pressable: ({
      children,
      onPress,
      disabled,
      accessibilityRole,
      accessibilityLabel,
      accessibilityState,
    }: Props) =>
      e(
        "button",
        {
          onClick: onPress,
          disabled,
          role: accessibilityRole,
          "aria-label": accessibilityLabel,
          "aria-selected": accessibilityState?.selected,
        },
        children,
      ),
    TextInput: (p: Props) =>
      e("input", {
        "aria-label": p.accessibilityLabel,
        value: p.value,
        onInput: (v: { currentTarget: HTMLInputElement }) =>
          p.onChangeText?.(v.currentTarget.value),
        readOnly: false,
        onChange: () => {},
      }),
    Image: (p: Props) => e("img", { alt: p.accessibilityLabel ?? "" }),
    StyleSheet: { create: (v: unknown) => v, hairlineWidth: 1 },
    Platform: { OS: "android" },
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
    Keyboard: { dismiss() {} },
    Alert: { alert() {} },
    AppState: {
      currentState: "active",
      addEventListener: (_: string, notify: (state: "active" | "background") => void) => {
        lifecycle.listeners.add(notify);
        return { remove: () => lifecycle.listeners.delete(notify) };
      },
    },
    Linking: { getInitialURL: async () => null, addEventListener: inert },
    BackHandler: { addEventListener: inert },
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => true,
      addEventListener: inert,
    },
    Animated: {
      View: box,
      Value: class {
        setValue() {}
      },
      timing: () => ({ start() {}, stop() {} }),
    },
  };
});
const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
  createRoot(n: HTMLElement): { render(n: ReactNode): void; unmount(): void };
};

it.each([false,true])("shows only the brand during restoration, authenticates and opens four tabs; optional-profile eligibility: %s", async (eligible) => {
  deviceValues.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div"),
    root = createRoot(host);
  const userId = "11111111-1111-4111-8111-111111111111",
    deviceId = "22222222-2222-4222-8222-222222222222";
  let allowRestore!: () => void;
  const gate = new Promise<void>((resolve) => {
    allowRestore = resolve;
  });
  const values = new Map<string, string>();
  const store = {
    get: async (k: string) => {
      await gate;
      return values.get(k) ?? null;
    },
    set: async (k: string, v: string) => {
      values.set(k, v);
    },
    remove: async (k: string) => {
      values.delete(k);
    },
  };
  const profile = {
    nativeSignupProfileEligible: eligible,
    id: userId,
    nickname: "모의 사용자",
    avatarObjectKey: null,
    signupProvider: "email",
    role: "member",
    ledgerTimeZone: "Asia/Seoul",
    version: 1,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  };
  const session = {
    authenticated: true,
    userId,
    deviceId,
    refreshAt: "2099-01-01T00:00:00.000Z",
  };
  const list = async () => ({ items: [], nextCursor: null });
  const client = {
    origin: "https://fixture.example.test",
    signIn: async (input: { email: string; password: string }) => {
      if (
        input.email !== "qa@example.test" ||
        input.password !== "synthetic-password"
      )
        throw Error("fixture rejected");
      return { sessionToken: "A".repeat(43), session };
    },
    session: async () => session,
    transactions: list,
    ledger: {
      profile: async () => profile,
      accounts: list,
      categories: list,
      financial: {
        ledgerSummary: async (query: {
          groupBy: string;
          from: string;
          to: string;
        }) => ({
          ...query,
          totals: { incomeKrw: 0, expenseKrw: 0 },
          groups: [],
          buckets: [],
          ledgerTimeZone: "Asia/Seoul",
        }),
      },
    },
  };
  const manager = new SessionManager(
    client as unknown as ConstructorParameters<typeof SessionManager>[0],
    store,
    () => deviceId,
  );
  const entry = new EntryFlow({
    origin: client.origin,
    manager,
    storage: store,
    now: Date.now,
    createVerifier: () => "A".repeat(64),
    challenge: async () => "A".repeat(43),
    openBrowser: async () => {
      throw Error("unexpected browser");
    },
    api: {
      availability: async () => ({ available: true, enabledProviders: [] }),
      start: async () => {
        throw Error("unexpected email request");
      },
      redeem: async () => {
        throw Error("unexpected callback");
      },
    },
  });
  vi.mocked(createRuntime).mockReturnValue({ manager, entry });
  const byLabel = (s: string) =>
    Array.from(host.querySelectorAll("button")).find(
      (x) => x.getAttribute("aria-label") === s || x.textContent === s,
    );
  try {
    await act(async () => root.render(h(Index)));
    expect(host.querySelector('img[alt="조씨가계부"]')).not.toBeNull();
    expect(host.querySelector("input")).toBeNull();
    expect(host.querySelector('[role="tab"]')).toBeNull();
    await act(async () => allowRestore());
    const secret = host.querySelector<HTMLInputElement>('input[aria-label="비밀번호"]')!;
    await act(async () => {
      secret.value = "discard-on-background";
      secret.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(secret.value).toBe("discard-on-background");
    await act(async () => lifecycle.move("background"));
    expect(host.querySelector("input")).toBeNull();
    await act(async () => lifecycle.move("active"));
    expect(host.querySelector<HTMLInputElement>('input[aria-label="비밀번호"]')?.value).toBe("");
    for (const [label, value] of [
      ["이메일", "qa@example.test"],
      ["비밀번호", "synthetic-password"],
    ] as const) {
      const field = host.querySelector<HTMLInputElement>(
        'input[aria-label="' + label + '"]',
      );
      expect(field, label).toBeTruthy();
      await act(async () => {
        field!.value = value;
        field!.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
    await act(async () => byLabel("로그인")!.click());
    expect(manager.snapshot()).toEqual({ status: "ready", userId });
    if (eligible) {
      expect(host.textContent).toContain("맞춤 혜택 프로필");
      expect(host.querySelector('[role="tab"]')).toBeNull();
      await act(async () => byLabel("사진 등록")!.click());
      expect(byLabel("이 사진 사용")).toBeTruthy();
      expect(byLabel("저장하고 계속")!.disabled).toBe(true);
      await act(async () => byLabel("취소")!.click());
      expect(byLabel("사진 등록")).toBeTruthy();
      await act(async () => byLabel("사진 등록")!.click());
      await act(async () => byLabel("이 사진 사용")!.click());
      expect(byLabel("사진 변경")).toBeTruthy();
      await act(async () => byLabel("사진 변경")!.click());
      await act(async () => byLabel("취소")!.click());
      expect(byLabel("삭제")).toBeTruthy();
      await act(async () => byLabel("삭제")!.click());
      const date = host.querySelector<HTMLInputElement>('input[aria-label="생년월일 (선택)"]')!;
      await act(async () => {date.value="2025-02-29";date.dispatchEvent(new Event("input",{bubbles:true}));});
      await act(async () => byLabel("저장하고 계속")!.click());
      expect(host.textContent).toContain("생년월일을 확인해 주세요");
      await act(async () => byLabel("건너뛰기")!.click());
      expect([...deviceValues.values()]).not.toContain("2025-02-29");
      expect(deviceValues.get("account-book.optional-profile.v1."+userId)).toBeUndefined();
      expect(deviceValues.get("account-book.optional-profile.v1."+userId+".dismissed")).toBe("1");
    } else expect(host.textContent).not.toContain("맞춤 혜택 프로필");
    expect(host.textContent).toContain("모의 사용자");
    for (const tab of ["홈", "장부", "분석", "내 정보"]) {
      await act(async () => byLabel(tab)!.click());
      expect(byLabel(tab)?.getAttribute("aria-selected")).toBe("true");
    }
    expect(byLabel("알림 설정")).toBeTruthy();
    await act(async () => lifecycle.move("background"));
    expect(host.querySelector('[role="tab"]')).toBeNull();
    expect(host.textContent).not.toContain("모의 사용자");
    await act(async () => lifecycle.move("active"));
    expect(manager.snapshot().status).toBe("ready");
    expect(byLabel("홈")).toBeTruthy();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
