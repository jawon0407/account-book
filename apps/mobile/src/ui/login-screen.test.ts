// @vitest-environment jsdom
import { createRequire } from "node:module";
import { act, createElement as h, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LoginScreen } from "./login-screen";
import { AuthField } from "./auth-form";
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "div" }));
const memory = vi.hoisted(() => new Map<string,string>());
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => memory.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { memory.set(key,value); },
  deleteItemAsync: async (key: string) => { memory.delete(key); },
}));

// Real React state and auth form. Only substitute OS host elements and the network boundary.
vi.mock("react-native", async () => {
  const { createElement: h } = await import("react");
  type Host = {
    children?: ReactNode;
    accessibilityLabel?: string;
    accessibilityRole?: string;
    onPress?: () => void;
    disabled?: boolean;
    style?: unknown;
    pointerEvents?: string;
  };
  const view = ({ children, accessibilityLabel, accessibilityRole, style, pointerEvents }: Host) =>
    h(
      "div",
      { role: accessibilityRole, "aria-label": accessibilityLabel,
        "data-native-style": JSON.stringify(Object.assign({}, ...[style].flat(Infinity).filter(Boolean))),
        "data-pointer-events": pointerEvents },
      children,
    );
  return {
    KeyboardAvoidingView: view,
    ScrollView: view,
    Text: view,
    View: view,
    Image: () => null,
    Platform: { OS: "android" },
    StyleSheet: { create: (s: unknown) => s },
    Pressable: ({ children, accessibilityLabel, onPress, disabled }: Host) =>
      h(
        "button",
        { disabled, "aria-label": accessibilityLabel, onClick: onPress },
        children,
      ),
    TextInput: ({
      accessibilityLabel,
      value,
      editable,
      secureTextEntry,
      onChangeText,
      style,
    }: {
      accessibilityLabel: string;
      value: string;
      editable?: boolean;
      secureTextEntry?: boolean;
      onChangeText: (s: string) => void;
      style?: unknown;
    }) =>
      h("input", {
        "aria-label": accessibilityLabel,
        "data-native-style": JSON.stringify(Object.assign({}, ...[style].flat(Infinity).filter(Boolean))),
        type: secureTextEntry ? "password" : "text",
        disabled: editable === false,
        value,
        onChange: () => {},
        onInput: (e: { currentTarget: HTMLInputElement }) =>
          onChangeText(e.currentTarget.value),
      }),
  };
});

const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
  createRoot(c: Element): { render(r: ReactNode): void; unmount(): void };
};
let c: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(() => {
  memory.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  c = document.createElement("div");
  root = createRoot(c);
});
afterEach(async () => {
  await act(() => root.unmount());
  vi.unstubAllGlobals();
});
const input = (label: string) =>
  c.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
const btn = (name: string) =>
  [...c.querySelectorAll("button")].find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent) === name,
  );
it("uses the signed-off auxiliary families for labels, dynamic placeholders and a typed password without remounting its native input", async () => {
  const nativeStyle = (node: Element) => JSON.parse(node.getAttribute("data-native-style") ?? "{}");
  const label = (value:string) => [...c.querySelectorAll("div")].find(el=>el.children.length===0 && el.textContent===value)!;
  await act(()=>root.render(h(LoginScreen,{error:null,onSubmit:vi.fn(),onRecovery:vi.fn(),onOAuth:vi.fn(),providers:["google"],entryAvailable:true})));
  expect(nativeStyle(label("이메일")).fontFamily).toBe("Noto Sans");
  expect(nativeStyle(label("비밀번호")).fontFamily).toBe("Inter");
  expect(nativeStyle(input("이메일")).fontFamily).toBe("Inter");
  expect(nativeStyle(label("비밀번호를 잊으셨나요?"))).toMatchObject({fontFamily:"Noto Sans",fontWeight:"300"});
  expect(nativeStyle(label("또는 다음으로 로그인")).fontFamily).toBe("Noto Sans");
  const p={label:"새 비밀번호",autoComplete:"new-password" as const,secureTextEntry:true,placeholder:"12자 이상 입력해 주세요"};
  await act(()=>root.render(h(AuthField,{...p,value:""})));
  const before=input(p.label);
  expect(nativeStyle(before).fontFamily).toBe("Noto Sans");
  await act(()=>root.render(h(AuthField,{...p,value:"demo"})));
  expect(input(p.label)).toBe(before);
  expect(nativeStyle(before).fontFamily).toBe("Inter");
  expect(before.type).toBe("password");
});
it("draws compact field chrome inside, not on top of, the full touch area of the password and its reveal control", async () => {
  await act(() => root.render(h(AuthField, {label:"비밀번호", value:"example", secureTextEntry:true, revealable:true})));
  const target = input("비밀번호").parentElement!;
  const nativeStyle = (node:Element | null) => JSON.parse(node?.getAttribute("data-native-style") ?? "{}");
  const frame = target.querySelector('[data-pointer-events="none"]');
  expect(nativeStyle(target).minHeight).toBeGreaterThanOrEqual(48);
  expect(nativeStyle(frame)).toMatchObject({position:"absolute",top:4,bottom:4,borderRadius:6});
  expect(btn("비밀번호 표시")?.parentElement).toBe(target);
  await act(() => btn("비밀번호 표시")!.click());
  expect(input("비밀번호").type).toBe("text");
});
async function fill(label: string, value: string) {
  await act(() => {
    const field = input(label);
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("keeps the old opted-in address after a rejected sign-in, and removes only storage when unchecked", async () => {
  memory.set("account-book.remembered-email.v1","saved@example.test");
  await act(() => root.render(h(LoginScreen,{error:null,onSubmit:async () => {throw Error("rejected");}})));
  expect(input("이메일").value).toBe("saved@example.test");
  await fill("이메일","other@example.test");
  await fill("비밀번호","sample password");
  await act(() => btn("로그인")!.click());
  expect([...memory.values()]).toEqual(["saved@example.test"]);
  await act(() => btn("이메일 저장")!.click());
  expect(memory.size).toBe(0);
  expect(input("이메일").value).toBe("other@example.test");
});

it("blocks concurrent email requests and removes the password from the input before a pending network request settles", async () => {
  let finish!: () => void;
  const send = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await act(() => root.render(h(LoginScreen, { onSubmit: send, error: null })));
  await fill("이메일", " sample@example.test ");
  await fill("비밀번호", " example-pass ");
  expect(input("비밀번호").type).toBe("password");
  const login = btn("로그인")!;
  await act(() => {
    login.click();
    login.click();
  });
  expect(send.mock.calls).toEqual([["sample@example.test", " example-pass "]]);
  expect(input("비밀번호").value).toBe("");
  expect(input("비밀번호").disabled).toBe(true);
  await act(() => finish());
  expect(input("비밀번호").disabled).toBe(false);
});

it("allows only connected providers, disables competing actions during external auth, and never invents ID storage", async () => {
  const oauth = vi.fn(),
    submit = vi.fn(async () => {}),
    signup = vi.fn(),
    recovery = vi.fn();
  const base = {
    onSubmit: submit,
    onOAuth: oauth,
    onSignUp: signup,
    onRecovery: recovery,
    entryAvailable: true,
    error: null,
    providers: ["naver" as const],
  };
  await act(() => root.render(h(LoginScreen, { ...base, busy: true })));
  expect(btn("로그인")?.disabled).toBe(true);
  expect(btn("네이버로 로그인")?.disabled).toBe(true);
  expect(btn("카카오로 로그인")).toBeUndefined();
  expect(c.textContent).not.toContain("아이디 저장");
  await act(() => root.render(h(LoginScreen, base)));
  await act(() => btn("네이버로 로그인")!.click());
  expect(oauth.mock.calls).toEqual([["naver"]]);
  await act(() =>
    root.render(h(LoginScreen, { ...base, entryAvailable: false })),
  );
  expect(btn("네이버로 로그인")?.disabled ?? true).toBe(true);
  expect(btn("로그인")?.disabled).toBe(false);
});

it("never submits blank credentials and presents a safe accessible validation error", async () => {
  const send = vi.fn(async () => {});
  await act(() => root.render(h(LoginScreen, { error: null, onSubmit: send })));
  await act(() => btn("로그인")!.click());
  expect(send).not.toHaveBeenCalled();
  expect(c.querySelector('[role="alert"]')?.textContent).toMatch(/이메일/);
});

it("hides a revealed new password again when the shared field is cleared or locked", async () => {
  const props = {
    label: "새 비밀번호",
    secureTextEntry: true,
    revealable: true,
    onChangeText: () => {},
  };
  await act(() =>
    root.render(h(AuthField, { ...props, value: "example-secret" })),
  );
  expect(input("새 비밀번호").type).toBe("password");
  await act(() => btn("새 비밀번호 표시")!.click());
  expect(input("새 비밀번호").type).toBe("text");
  await act(() =>
    root.render(h(AuthField, { ...props, value: "", editable: false })),
  );
  await act(() => root.render(h(AuthField, { ...props, value: "different" })));
  expect(input("새 비밀번호").type).toBe("password");
});

it("does not expose unexpected transport errors or retain passwords on failure", async () => {
  await act(() =>
    root.render(
      h(LoginScreen, {
        error: null,
        onSubmit: async () => {
          throw new Error("secret-test-detail");
        },
      }),
    ),
  );
  await fill("이메일", "sample@example.test");
  await fill("비밀번호", "example-secret");
  await act(async () => btn("로그인")!.click());
  expect(input("비밀번호").value).toBe("");
  expect(c.querySelector('[role="alert"]')?.textContent).toMatch(/다시/);
  expect(c.textContent).not.toContain("secret-test-detail");
});
