import { isValidElement, type ReactElement } from "react";
import { expect, it, vi } from "vitest";
import type { LedgerSummary } from "@account-book/contracts";
import { RegisterCalendar } from "./register-controls";

vi.mock("react-native", () => ({
  Image: "image",
  Modal: "modal",
  Pressable: "button",
  ScrollView: "scroll",
  View: "view",
  Text: "text",
  StyleSheet: { create: (styles: unknown) => styles },
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: "safe-area",
}));

type Props = {
  children?: unknown;
  accessibilityLabel?: string;
  onPress?: () => void;
};
function elements(node: unknown): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<Props>(node)
    ? [node, ...elements(node.props.children)]
    : [];
}
function text(node: unknown): string {
  if (Array.isArray(node)) return node.map(text).join(" ");
  return isValidElement<Props>(node)
    ? text(node.props.children)
    : typeof node === "string"
      ? node
      : "";
}

it("preserves hundred-won precision in compact calendar totals and opens the chosen date", () => {
  const totals: LedgerSummary["totals"] = {
    incomeKrw: 362500,
    expenseKrw: 75000,
    count: 3,
    netChangeKrw: 287500,
    transferInKrw: 0,
    transferOutKrw: 0,
    linkedReturnKrw: 0,
    compensationKrw: 0,
    incomeExcludingTransfersAndReturnsKrw: 362500,
    expenseExcludingTransfersKrw: 75000,
    netConsumptionKrw: 75000,
    uncertainTimeCount: 0,
  };
  const choose = vi.fn();
  const tree = RegisterCalendar({
    anchor: "2026-12-01",
    scope: {},
    day: null,
    onDay: choose,
    summary: {
      groupBy: "day",
      totals,
      buckets: [{ key: "2026-12-10", totals }],
    },
  });
  const date = elements(tree).find((node) =>
    node.props.accessibilityLabel?.startsWith("12월 10일"),
  );
  expect(text(date)).toContain("36.25만");
  expect(text(date)).toContain("7.5만");
  expect(date?.props.accessibilityLabel).toContain(
    "수입 362,500원, 지출 75,000원",
  );
  date?.props.onPress?.();
  expect(choose).toHaveBeenCalledWith("2026-12-10");
});
