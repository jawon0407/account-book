import { Modal, View } from "react-native";
import { Text } from "./app-typography";
import type { ReactNode } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { Action, FormPage } from "./form-controls";
import { common } from "./theme";

export type LedgerManagementAction =
  | "accounts"
  | "categories"
  | "mapping"
  | "duplicates"
  | "rules"
  | "relations"
  | "trash"
  | "opening-baselines"
  | "summary"
  | "collector"
  | "refresh"
  | "signOut";

const sections: {
  title: string;
  actions: { id: LedgerManagementAction; label: string }[];
}[] = [
  {
    title: "장부 설정",
    actions: [
      { id: "accounts", label: "계좌 관리" },
      { id: "categories", label: "카테고리 관리" },
      { id: "opening-baselines", label: "계좌별 시작 잔액" },
    ],
  },
  {
    title: "알림 기록 관리",
    actions: [
      { id: "duplicates", label: "중복 확인" },
      { id: "mapping", label: "알림과 계좌 연결" },
      { id: "rules", label: "자동분류 규칙 (선택)" },
      { id: "collector", label: "수집 설정" },
    ],
  },
  {
    title: "현재 장부",
    actions: [
      { id: "relations", label: "이체·구매·환불 연결" },
      { id: "trash", label: "휴지통 · 30일 복구" },
      { id: "summary", label: "입출금·소비 통계" },
      { id: "refresh", label: "새로고침" },
      { id: "signOut", label: "로그아웃" },
    ],
  },
];

/** @param onSelect 선택한 목적지만 부모에 전달한다. 서버 쓰기·로그아웃은 부모가 처리한다. */
export function LedgerManagementMenu({
  onClose,
  onSelect,
  listControls,
}: {
  onClose(): void;
  onSelect(action: LedgerManagementAction): void;
  listControls?: ReactNode;
}) {
  return (
    <Modal visible animationType="none" onRequestClose={onClose}>
      <SafeAreaView style={common.page}>
        <FormPage>
          <Action label="장부로 돌아가기" secondary action={onClose} />
          <Text accessibilityRole="header" style={common.title}>
            장부 관리
          </Text>
          {listControls}
          {sections.map((section) => (
            <View key={section.title} style={{ gap: 8 }}>
              <Text accessibilityRole="header" style={common.body}>
                {section.title}
              </Text>
              {section.actions.map((item) => (
                <Action
                  key={item.id}
                  label={item.label}
                  secondary
                  action={() => onSelect(item.id)}
                />
              ))}
            </View>
          ))}
        </FormPage>
      </SafeAreaView>
    </Modal>
  );
}
