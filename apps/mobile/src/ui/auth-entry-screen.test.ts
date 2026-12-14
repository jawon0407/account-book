// @vitest-environment jsdom
import { createRequire } from "node:module";
import { act, createElement as h, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { NativeEntryStart } from "@account-book/contracts";
import { EntryFlow } from "../auth/entry-flow";
import { AuthEntryScreen } from "./auth-entry-screen";

// Real React/forms and EntryFlow; only RN hosts and device/service boundaries are replaced.
const devicePreferences = vi.hoisted(() => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => {}),
  deleteItemAsync: vi.fn(async () => {}),
}));
vi.mock("expo-secure-store", () => devicePreferences);
vi.mock("react-native", async () => {
  const { createElement: host } = await import("react");
  type Props = {
    children?: ReactNode;
    accessibilityLabel?: string;
    accessibilityRole?: string;
    onPress?: () => void;
    disabled?: boolean;
    style?: unknown;
  };
  const alignment = (style: unknown) =>
    Object.assign({}, ...[style].flat(Infinity).filter(Boolean)).textAlign;
  const view = ({ children }: Props) => host("div", null, children);
  return {
    View: view,
    ScrollView: view,
    KeyboardAvoidingView: view,
    Image: () => null,
    Platform: { OS: "android", select: (v: { android: unknown }) => v.android },
    BackHandler: { addEventListener: () => ({ remove: () => {} }) },
    StyleSheet: { create: (v: unknown) => v, hairlineWidth: 1 },
    useWindowDimensions: () => ({ width: 360, height: 700, fontScale: 1 }),
    Text: ({ children, accessibilityRole, style }: Props) =>
      host(
        "span",
        { role: accessibilityRole, style: { textAlign: alignment(style) } },
        children,
      ),
    Pressable: ({ children, onPress, accessibilityLabel, disabled }: Props) =>
      host(
        "button",
        { onClick: onPress, "aria-label": accessibilityLabel, disabled },
        children,
      ),
    TextInput: (p: {
      accessibilityLabel: string;
      value: string;
      onChangeText(s: string): void;
      secureTextEntry?: boolean;
      editable?: boolean;
    }) =>
      host("input", {
        "aria-label": p.accessibilityLabel,
        type: p.secureTextEntry ? "password" : "text",
        value: p.value,
        disabled: p.editable === false,
        onChange: () => {},
        onInput: (e: { currentTarget: HTMLInputElement }) =>
          p.onChangeText(e.currentTarget.value),
      }),
  };
});
vi.mock("react-native-safe-area-context", async () => {
  const { Fragment } = await import("react");
  return {
    SafeAreaView: Fragment,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});
const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
  createRoot(n: HTMLElement): { render(n: ReactNode): void; unmount(): void };
};
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  if (root) await act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});
const deviceId = "11111111-1111-4111-8111-111111111111",
  flowId = "22222222-2222-4222-8222-222222222222";
const proof = "A".repeat(43),
  secret = "long-test-value";
async function mount(screen: "sign_up" | "recovery") {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const sent: NativeEntryStart[] = [];
  const writes: string[] = [];
  const remove = vi.fn(async () => {});
  const onSignIn = vi.fn(async () => {});
  const entry = new EntryFlow({
    origin: "https://example.invalid",
    manager: {
      entryScope: () => ({ deviceId, generation: 3 }),
      acceptEntryCredential: async () => {
        throw Error("unexpected login");
      },
    },
    storage: {
      get: async () => null,
      set: async (_key, value) => {
        writes.push(value);
      },
      remove,
    },
    api: {
      availability: async () => ({ available: true, enabledProviders: [] }),
      start: async (v) => {
        sent.push(v);
        return {
          flowId,
          expiresAt: "2030-01-01T00:00:00.000Z",
          browserUrl: null,
        };
      },
      redeem: async () => ({
        status: screen === "recovery" ? "password_updated" : "sign_in_required",
      }),
    },
    createVerifier: () => proof,
    challenge: async () => proof,
    now: () => Date.parse("2026-12-02T12:00:00Z"),
    openBrowser: async () => {},
  });
  await entry.restore();
  entry.show(screen);
  const region = document.createElement("div");
  document.body.append(region);
  root = createRoot(region);
  await act(async () =>
    root!.render(h(AuthEntryScreen, { entry, error: null, onSignIn })),
  );
  function fields() {
    return [...region.querySelectorAll("input")].map((el) =>
      el.getAttribute("aria-label"),
    );
  }
  async function type(label: string, value: string) {
    const el = region.querySelector<HTMLInputElement>(
      'input[aria-label="' + label + '"]',
    );
    expect(el).toBeTruthy();
    await act(async () => {
      el!.value = value;
      el!.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  async function press(label: string) {
    const el = [...region.querySelectorAll("button")].find(
      (b) => (b.getAttribute("aria-label") ?? b.textContent) === label,
    );
    expect(el).toBeTruthy();
    await act(async () => el!.click());
  }
  const callback = () =>
    act(async () =>
      entry.acceptReturn(
        "account-book-dev://auth-return?flowId=" +
          flowId +
          "&state=" +
          proof +
          "&code=" +
          proof,
      ),
    );
  return {
    region,
    entry,
    fields,
    sent,
    writes,
    remove,
    onSignIn,
    type,
    press,
    callback,
  };
}
it("shows the field warning beneath the relevant input on the right and lets an existing member return via the signup footer without starting signup", async () => {
  const u = await mount("sign_up");
  await u.press("회원가입");
  const alert = u.region.querySelector<HTMLElement>('[role="alert"]');
  expect(
    alert?.parentElement?.querySelector("input")?.getAttribute("aria-label"),
  ).toBe("이름");
  expect(alert?.style.textAlign).toBe("right");
  const login = u.region.querySelector('button[aria-label="로그인하기"]');
  expect(login?.parentElement?.textContent).toContain("계정이 있으신가요?");
  await u.press("로그인하기");
  expect(u.entry.snapshot().screen).toBe("login");
  await u.press("로그인");
  expect(
    u.region.querySelector<HTMLElement>('[role="alert"]')?.style.textAlign,
  ).toBe("right");
  expect(u.sent).toEqual([]);
});
it("requires the signup name and nickname, sends them only in the start request, and shows success only after redemption", async () => {
  const u = await mount("sign_up");
  expect(u.fields()).toEqual([
    "이름",
    "닉네임",
    "이메일",
    "비밀번호",
    "비밀번호 확인",
  ]);
  await u.type("이름", "  합성 이름  ");
  await u.type("닉네임", "   ");
  await u.press("회원가입");
  expect(u.sent).toHaveLength(0);
  expect(u.region.querySelector('[role="alert"]')?.textContent).toContain(
    "닉네임",
  );
  await u.type("닉네임", "  합성별칭  ");
  await u.type("이메일", "bad");
  await u.press("회원가입");
  expect(u.sent).toHaveLength(0);
  expect(u.region.textContent).toContain("이메일 주소");
  await u.type("이메일", "  test@example.invalid  ");
  await u.type("비밀번호", secret);
  await u.type("비밀번호 확인", "mismatch");
  await u.press("회원가입");
  expect(u.sent).toHaveLength(0);
  expect(u.region.textContent).toContain("일치하지");
  await u.type("비밀번호 확인", secret);
  await u.press("회원가입");
  expect(u.sent).toHaveLength(1);
  expect(u.sent[0]).toMatchObject({
    purpose: "sign_up",
    name: "합성 이름",
    nickname: "합성별칭",
    email: "test@example.invalid",
    password: secret,
  });
  expect(u.fields()).toEqual([]);
  expect(u.writes.join("")).not.toMatch(/합성|test@example|long-test-value/);
  expect(JSON.stringify(u.entry.snapshot())).not.toContain("합성");
  expect(u.region.textContent).not.toContain("회원가입 완료");
  await u.callback();
  expect(u.region.textContent).toContain("회원가입 완료");
  await u.press("로그인하기");
  expect(u.entry.snapshot().screen).toBe("login");
});
it("sends a recovery name and email together but not to storage, and requires a bound link before changing the password", async () => {
  const u = await mount("recovery");
  expect(u.fields()).toEqual(["이름", "이메일"]);
  await u.type("이름", "  합성 이름 ");
  await u.type("이메일", "test@example.invalid");
  await u.press("다음");
  expect(u.sent[0]).toMatchObject({
    purpose: "recovery",
    name: "합성 이름",
    email: "test@example.invalid",
  });
  expect(u.writes.join("")).not.toMatch(/합성|test@example/);
  expect(u.entry.snapshot().screen).toBe("waiting");
  await u.callback();
  expect(u.fields()).toEqual(["새 비밀번호", "비밀번호 확인"]);
  await u.type("새 비밀번호", secret);
  await u.press("확인");
  expect(u.entry.snapshot().screen).toBe("password");
  await u.type("비밀번호 확인", secret);
  await u.press("확인");
  expect(u.region.textContent).toContain("비밀번호 변경 완료");
  expect(u.fields()).toEqual([]);
});
it("does not invent a name for a legacy recovery or imply that the account was found", async () => {
  const u = await mount("recovery");
  await u.type("이메일", "legacy@example.invalid");
  await u.press("다음");
  expect(u.sent).toHaveLength(1);
  expect(u.sent[0]).not.toHaveProperty("name");
  expect(u.entry.snapshot().screen).toBe("waiting");
  expect(u.region.textContent).toContain("메일을 확인");
  expect(u.region.textContent).not.toMatch(/계정을 찾|존재하지/);
});
it("does not treat failure to clear the previous entry proof as a successful email login", async () => {
  const u = await mount("sign_up");
  await u.press("로그인하기");
  await u.type("이메일", "test@example.invalid");
  await u.type("비밀번호", secret);
  await u.press("이메일 저장");
  u.remove.mockRejectedValueOnce(Error("fixture-only"));
  await u.press("로그인");
  expect(u.onSignIn).not.toHaveBeenCalled();
  expect(devicePreferences.setItemAsync).not.toHaveBeenCalled();
  expect(u.region.textContent).toContain("로그인을 완료하지 못했어요");
});
