import { expect, it, vi } from "vitest";
import type { SessionManager } from "../auth/session-manager";
import { ReferenceWorkspace } from "./reference-workspace";
import { ClientError } from "../api/client-error";
const user = "11111111-1111-4111-8111-111111111111",
  key = "22222222-2222-4222-8222-222222222222";
it("keeps optional rule drafts for the same user and discards them on account switching", async () => {
  const api = {
    classificationRules: vi.fn().mockResolvedValue({ items: [] }),
    saveClassificationRule: vi.fn(),
  };
  const workspace = new ReferenceWorkspace(
    api as unknown as SessionManager,
    () => key,
  );
  workspace.acceptSession({ status: "ready", userId: user });
  const model = workspace.classificationRules();
  await model.load();
  const draft = {
    id: key,
    expectedVersion: 0,
    name: "합성 규칙",
    enabled: false,
    kind: "expense" as const,
    categoryId: key,
    counterparties: ["합성 상점"],
    accountId: null,
    sourceApp: null,
    minAmount: null,
    maxAmount: null,
    weekdays: [],
    startTime: null,
    endTime: null,
  };
  model.begin(draft);
  workspace.acceptSession({ status: "verifying" });
  workspace.acceptSession({ status: "ready", userId: user });
  expect(workspace.classificationRules()).toBe(model);
  expect(model.snapshot().draft).toEqual(draft);
  expect(api.saveClassificationRule).not.toHaveBeenCalled();
  workspace.acceptSession({ status: "ready", userId: key });
  expect(workspace.classificationRules()).not.toBe(model);
  expect(workspace.classificationRules().snapshot().draft).toBeNull();
  await model.save();
  expect(api.saveClassificationRule).not.toHaveBeenCalled();
});
it("preserves the draft and uncertain creation key across verification, but not accounts", async () => {
  const api = {
    accounts: vi.fn().mockResolvedValue({ items: [] }),
    createAccount: vi.fn().mockRejectedValue(new ClientError("NETWORK")),
  };
  const workspace = new ReferenceWorkspace(
    api as unknown as SessionManager,
    () => key,
  );
  expect(() => workspace.get("accounts")).toThrow("REFERENCE_SESSION_REQUIRED");
  workspace.acceptSession({ status: "ready", userId: user });
  const model = workspace.get("accounts");
  await model.load();
  model.begin();
  model.edit({ name: "합성 생활비" });
  await model.save();
  const before = model.snapshot();
  workspace.acceptSession({ status: "verifying" });
  workspace.acceptSession({ status: "unavailable" });
  workspace.acceptSession({ status: "ready", userId: user });
  expect(workspace.get("accounts")).toBe(model);
  expect(model.snapshot()).toBe(before);
  expect(before).toMatchObject({
    blocked: true,
    draft: { name: "합성 생활비", key },
  });
  workspace.acceptSession({ status: "ready", userId: key });
  expect(workspace.get("accounts").snapshot().draft).toBeNull();
  model.edit({ name: "늦은 편집" });
  expect(model.snapshot()).toBe(before);
  workspace.acceptSession({ status: "signed_out" });
  expect(() => workspace.get("accounts")).toThrow();
});
