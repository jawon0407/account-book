import { isValidElement } from "react";
import { expect, it, vi } from "vitest";
import { ClientError } from "../api/client-error";
import { ManualWorkspace } from "../ledger/manual-workspace";
import { ResidenceScreen } from "./residence-screen";

// Inspect the native component tree without adding a DOM/native rendering dependency.
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return {
    ...react,
    useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
    useState: (initial: unknown) => [initial, vi.fn()],
    useRef: (current: unknown) => ({ current }),
  };
});
vi.mock("react-native", () => ({ Text: "p" }));
vi.mock("./theme", () => ({ common: {} }));
vi.mock("./form-controls", () => ({
  FormPage: "section",
  Field: "input",
  Action: "button",
}));

function content(node: unknown): string {
  if (Array.isArray(node)) return node.map(content).join(" ");
  if (isValidElement<{ children?: unknown; label?: string }>(node))
    return `${node.props.label ?? ""} ${content(node.props.children)}`;
  return typeof node === "string" ? node : "";
}

it("shows a retry action when residence recovery cannot load profile data", async () => {
  const workspace = new ManualWorkspace(
    {
      profile: async () => {
        throw new ClientError("NETWORK");
      },
      accounts: async () => ({ items: [] }),
      categories: async () => ({ items: [] }),
      updateProfile: vi.fn(),
      createTransaction: vi.fn(),
    },
    () => "unused",
    () => "2026-11-03",
    () => "Asia/Seoul",
  );
  workspace.acceptSession({ status: "ready", userId: "test-owner" });
  workspace.open("collector");
  workspace.open("residence");
  await workspace.load();
  const html = content(ResidenceScreen({ workspace }));
  expect(html).toContain("설정 정보를 불러오지 못했어요");
  expect(html).toContain("설정 정보 다시 불러오기");
  expect(html).toContain("알림 설정으로 돌아가기");
  expect(html).not.toContain("아직 설정하지 않았어요");
  workspace.dispose();
});
