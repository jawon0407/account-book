import { Pressable, View } from "react-native";
import { Text } from "./app-typography";
import type { TransactionListQuery } from "@account-book/contracts";
import { common, colors } from "./theme";

export type ReviewFilter = NonNullable<TransactionListQuery["review"]> | "all";
export const reviewOptions: { id: ReviewFilter; name: string }[] = [
  { id: "all", name: "전체" }, { id: "unassigned_account", name: "계좌 미지정" },
  { id: "uncategorized", name: "미분류" }, { id: "time_review", name: "시각 확인 필요" },
];
/** @param value 서버 조회에 적용한 단일 검토 필터. 분류 여부와 시각 확인 필요는 서로 독립이다. */
export function TransactionReviewFilter({ value, disabled, onChange }: { value: ReviewFilter; disabled: boolean; onChange(value: ReviewFilter): void }) {
  return <View style={{ gap: 8 }}>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {reviewOptions.map(option => <Pressable key={option.id} accessibilityRole="radio"
        accessibilityState={{ checked: option.id === value, disabled }} disabled={disabled}
        onPress={() => onChange(option.id)} style={[common.textButton, { borderWidth: 1, borderRadius: 12,
          borderColor: option.id === value ? colors.primary : colors.outline, backgroundColor: colors.surface }]}>
        <Text style={option.id === value ? common.link : common.secondary}>{option.name}</Text>
      </Pressable>)}
    </View>
    {value !== "all" ? <Text style={common.secondary}>현재 검색 범위에서 정리가 필요한 거래를 찾아요. 미지정·미분류 거래도 전체 입출금 합계에는 포함돼요.</Text> : null}
  </View>;
}
