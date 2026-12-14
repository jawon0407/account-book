import { isValidElement, type ReactElement } from "react";
import { expect, it, vi } from "vitest";
import { AccessConsentDialog } from "./access-consent-dialog";
import * as runtimePanel from "./collection-runtime-panel";
vi.mock("react-native", () => ({
  Modal: "modal",
  ScrollView: "scroll",
  Pressable: "button",
  Text: "text",
  View: "view",
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock("./theme", () => ({ colors: {}, common: {} }));
type ElementProps = {
  children?: unknown;
  onRequestClose?: () => void;
  onPress?: () => void;
  accessibilityLabel?: string;
};
function elements(k: unknown): ReactElement<ElementProps>[] {
  if (Array.isArray(k)) return k.flatMap(elements);
  return isValidElement<ElementProps>(k)
    ? [k, ...elements(k.props.children)]
    : [];
}
it("dismisses by Android back or not now without giving consent or opening settings", () => {
  const cancel = vi.fn(),
    allow = vi.fn(),
    alternate = vi.fn();
  const tree = elements(
    AccessConsentDialog({
      explanation: "합성 안내",
      confirmLabel: "동의하고 계속",
      onCancel: cancel,
      onConfirm: allow,
      alternate: { label: "권한 해제 설정", action: alternate },
    }),
  );
  tree[0]!.props.onRequestClose!();
  tree.find((n) => n.props.accessibilityLabel === "나중에")!.props.onPress!();
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(allow).not.toHaveBeenCalled();
  expect(alternate).not.toHaveBeenCalled();
  tree.find((n) => n.props.accessibilityLabel === "권한 해제 설정")!.props
    .onPress!();
  expect(alternate).toHaveBeenCalledOnce();
  expect(allow).not.toHaveBeenCalled();
});

it("shows all three explicit bank starts and never starts on cancel or Android back", () => {
  expect(typeof runtimePanel.BankPilotStartDialog).toBe("function");
  const cancel = vi.fn();
  const kakao = vi.fn(), toss = vi.fn(), kb = vi.fn();
  const tree = elements(runtimePanel.BankPilotStartDialog({
    explanation: "새 입출금 한 건만 기록해요.",
    onCancel: cancel,
    options: [
      { label: "카카오뱅크 시험 시작", confirm: kakao },
      { label: "토스 시험 시작", confirm: toss },
      { label: "KB스타뱅킹 시험 시작", confirm: kb },
    ],
  }));
  const press = (label: string) => tree.find((n) => n.props.accessibilityLabel === label)!.props.onPress!();
  tree[0]!.props.onRequestClose!();
  press("취소");
  expect(cancel).toHaveBeenCalledTimes(2);
  expect(kakao).not.toHaveBeenCalled();
  expect(toss).not.toHaveBeenCalled();
  expect(kb).not.toHaveBeenCalled();
  press("KB스타뱅킹 시험 시작");
  expect(kb).toHaveBeenCalledOnce();
  expect(kakao).not.toHaveBeenCalled();
  expect(toss).not.toHaveBeenCalled();
  press("카카오뱅크 시험 시작");
  press("토스 시험 시작");
  expect(kakao).toHaveBeenCalledOnce();
  expect(toss).toHaveBeenCalledOnce();
});
