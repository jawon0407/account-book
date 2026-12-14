import { expect, it } from "vitest";
import {
  ClassificationRuleSaveSchema,
  ClassificationRuleListSchema,
} from "./classification-rules.js";
const value = {
  id: "11111111-1111-4111-8111-111111111111",
  expectedVersion: 0,
  name: "합성",
  enabled: false,
  kind: "expense",
  categoryId: "22222222-2222-4222-8222-222222222222",
  counterparties: ["합성"],
  accountId: null,
  sourceApp: null,
  minAmount: null,
  maxAmount: null,
  weekdays: [],
  startTime: null,
  endTime: null,
};
it("requires complete bounded explicit conditions", () => {
  expect(ClassificationRuleSaveSchema.safeParse(value).success).toBe(true);
  for (const patch of [
    { enabled: undefined },
    { weekdays: [1, 1] },
    { weekdays: [7] },
    { counterparties: [""] },
    { counterparties: ["a", "a"] },
    { counterparties: ["a\u0000b"] },
    { name: "a\ud800b" },
    { startTime: "22:00" },
    { startTime: "22:00", endTime: "22:00" },
    { minAmount: 2, maxAmount: 1 },
    { userId: value.id },
  ])
    expect(
      ClassificationRuleSaveSchema.safeParse({ ...value, ...patch }).success,
    ).toBe(false);
});
it("bounds the full rule list below the 1 MiB BFF response budget", () => {
  const { expectedVersion, ...fields } = value;
  void expectedVersion;
  const row = {
    ...fields,
    name: "가".repeat(50),
    counterparties: Array.from({ length: 10 }, (_, i) => "가".repeat(199) + i),
    version: Number.MAX_SAFE_INTEGER,
    updatedAt: "2026-11-04T00:00:00.000Z",
  };
  const list = { items: Array.from({ length: 100 }, () => row) };
  expect(ClassificationRuleListSchema.safeParse(list).success).toBe(true);
  expect(Buffer.byteLength(JSON.stringify(list), "utf8")).toBeLessThan(
    1_048_576,
  );
  expect(
    ClassificationRuleListSchema.safeParse({ items: [...list.items, row] })
      .success,
  ).toBe(false);
});
