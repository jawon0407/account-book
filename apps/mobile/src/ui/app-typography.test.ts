// @vitest-environment jsdom
import { createRequire } from "node:module";
import { act, createElement as h, type ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Text, TextInput } from "./app-typography";
import { EnvironmentSettingsScreen } from "./environment-settings-screen";
import { textPreferences } from "../platform/text-size-preference";
import type { SessionManager } from "../auth/session-manager";

vi.mock("./brand-font", () => import("./brand-font.android"));
vi.mock("expo-secure-store", () => ({ setItemAsync: async () => {} }));
vi.mock("react-native", async () => {
  const { createElement: h } = await import("react");
  const flatten = (style: unknown) =>
    Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
  const box = ({ children }: { children?: ReactNode }) =>
    h("div", null, children);
  const host =
    (tag: string) =>
    ({
      style,
      children,
      allowFontScaling,
    }: {
      style: unknown;
      children?: ReactNode;
      allowFontScaling?: boolean;
    }) =>
      h(
        tag,
        {
          "data-style": JSON.stringify(flatten(style)),
          "data-disable-os": allowFontScaling === false ? "true" : undefined,
        },
        children,
      );
  return {
    Text: host("span"),
    TextInput: host("input"),
    View: box,
    ScrollView: box,
    FlatList: box,
    Modal: box,
    Pressable: ({
      children,
      onPress,
    }: {
      children?: ReactNode;
      onPress: () => void;
    }) => h("button", { onClick: onPress }, children),
    StyleSheet: { create: (s: unknown) => s, flatten },
    Alert: {},
  };
});
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "div" }));
const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
  createRoot(node: Element): {
    render(content: ReactNode): void;
    unmount(): void;
  };
};
let root: ReturnType<typeof createRoot> | undefined;
async function mount(child: ReactNode) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  root = createRoot(host);
  await act(async () => root!.render(child));
  return host;
}
const style = (el: Element) =>
  JSON.parse(el.getAttribute("data-style") ?? "{}");
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  await textPreferences.apply("system");
  vi.unstubAllGlobals();
});

it("adds two Android sp before each app preference, preserving line spacing, custom input family and OS scaling", async () => {
  const common = { fontSize: 14, lineHeight: 21 };
  const tree = await mount([
    h(
      Text,
      { key: "a", style: [common, { fontSize: 18, lineHeight: 27 }] },
      "sample",
    ),
    h(TextInput, { key: "b", style: [common, { fontFamily: "Inter" }] }),
    h(Text, { key: "default" }, "unstyled"),
  ]);
  const sizes = () => [...tree.querySelectorAll("[data-style]")].map(style);
  expect(sizes()).toMatchObject([
    { fontSize: 20, lineHeight: 30 },
    { fontSize: 16, lineHeight: 24, fontFamily: "Inter" },
    { fontSize: 16 },
  ]);
  await act(() => textPreferences.apply("large"));
  expect(sizes()[0]).toMatchObject({ fontSize: 24, lineHeight: 36 });
  await act(() => textPreferences.apply("extraLarge"));
  expect(sizes()[0]).toMatchObject({ fontSize: 28, lineHeight: 42 });
  expect(sizes()[1].fontSize).toBe(22);
  expect(tree.querySelector("[data-disable-os]")).toBeNull();
});
it("renders measured Figma text and inputs without the legacy increment, retaining app and OS zoom", async () => {
  const metrics = { figmaMetrics: true, style: { fontSize: 16, lineHeight: 19 } };
  const tree = await mount(h("div", null, h(Text, metrics, "수입"), h(TextInput, metrics)));
  const values = () => [...tree.querySelectorAll("[data-style]")].map(style);
  expect(values()).toMatchObject([metrics.style, metrics.style]);
  await act(() => textPreferences.apply("extraLarge"));
  expect(values()).toMatchObject([{ fontSize: 22, lineHeight: 27 }, { fontSize: 22, lineHeight: 27 }]);
  expect(tree.querySelector("[data-disable-os]")).toBeNull();
});

it("leaves implicit nested sizes and faces inherited and enlarges explicit runs only once", async () => {
  const tree = await mount(h(Text, { style: { fontSize: 24, lineHeight: 30, fontFamily: "Inter", fontWeight: "700" } },
    h(Text, { style: { color: "#123456" } }, "inherit"),
    h(Text, { style: { fontSize: 12 } }, "explicit")));
  const values = () => [...tree.querySelectorAll("span")].map(style);
  expect(values()[0]).toMatchObject({ fontSize: 26, fontFamily: "Inter" });
  expect(values()[1]).toEqual({ color: "#123456" });
  expect(values()[2]).toEqual({ fontSize: 14 });
  await act(() => textPreferences.apply("extraLarge"));
  expect(values()[0].fontSize).toBe(36);
  expect(values()[1]).toEqual({ color: "#123456" });
  expect(values()[2].fontSize).toBe(20);
});

it("uses the same Android face and baseline in the settings preview, applying its unsaved selection only once", async () => {
  const tree = await mount(
    h(EnvironmentSettingsScreen, {
      manager: {
        snapshot: () => ({ status: "ready" }),
      } as unknown as SessionManager,
      onBack: () => {},
    }),
  );
  const preview = () =>
    style(
      [...tree.querySelectorAll("span")].find(
        (el) => el.textContent === "이번 달 지출 123,450원",
      )!,
    );
  const choose = async (label: string) =>
    act(() =>
      [...tree.querySelectorAll("button")]
        .find((b) => b.textContent === label)!
        .click(),
    );
  expect(preview()).toMatchObject({
    fontFamily: "Noto Sans KR",
    fontSize: 20,
    lineHeight: 30,
  });
  await choose("더 크게");
  expect(textPreferences.snapshot()).toBe("system");
  expect(preview()).toMatchObject({ fontSize: 28, lineHeight: 42 });
  await choose("적용");
  expect(preview().fontSize).toBe(28);
  await choose("기기 설정 따름");
  expect(preview().fontSize).toBe(20);
});
