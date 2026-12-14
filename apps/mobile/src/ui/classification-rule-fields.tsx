import { Switch, View } from "react-native";
import { Text } from "./app-typography";
import type {
  Account,
  Category,
  ClassificationRuleSave,
} from "@account-book/contracts";
import { Action, ChoiceField, Field } from "./form-controls";
import { common } from "./theme";
/** 모든 조건은 AND, 별칭/요일 안에서는 OR. 시간대는 거래에 저장한 거주 기준을 사용한다. */
export function ClassificationRuleFields({
  draft: d,
  accounts,
  categories,
  locked,
  edit,
}: {
  draft: ClassificationRuleSave;
  accounts: Account[];
  categories: Category[];
  locked: boolean;
  edit(p: Partial<ClassificationRuleSave>): void;
}) {
  return (
    <>
      <Field
        label="규칙 이름"
        value={d.name}
        editable={!locked}
        onChangeText={(name) => edit({ name })}
      />
      <ChoiceField
        label="입출금 방향"
        value={d.kind}
        disabled={locked}
        options={[
          { id: "expense", name: "지출" },
          { id: "income", name: "수입" },
        ]}
        onChange={(v) => {
          if (v) edit({ kind: v as "income" | "expense", categoryId: "" });
        }}
      />
      <Field
        label="정확한 거래 상대명 / 별칭 (한 줄에 하나)"
        value={d.counterparties.join("\n")}
        editable={!locked}
        multiline
        onChangeText={(v) => edit({ counterparties: v.split("\n") })}
        hint="부분 일치나 이름 추측을 하지 않아요. 최대 10개예요."
      />
      <ChoiceField
        label="지정할 카테고리"
        value={d.categoryId || null}
        disabled={locked}
        options={[
          { id: null, name: "선택해 주세요" },
          ...categories
            .filter((c) => c.archivedAt === null && c.kind === d.kind)
            .map((c) => ({
              id: c.id,
              name: `${c.parentId ? `${categories.find((p) => p.id === c.parentId)?.name ?? "대분류"} / ` : ""}${c.name}`,
            })),
        ]}
        onChange={(id) => edit({ categoryId: id ?? "" })}
      />
      <ChoiceField
        label="계좌 조건 (선택)"
        value={d.accountId}
        disabled={locked}
        options={[
          { id: null, name: "모든 계좌·미지정 포함" },
          ...accounts
            .filter((a) => a.archivedAt === null)
            .map((a) => ({ id: a.id, name: a.name })),
        ]}
        onChange={(accountId) => edit({ accountId })}
      />
      <Field
        label="출처 앱 패키지 (선택)"
        value={d.sourceApp ?? ""}
        editable={!locked}
        autoCapitalize="none"
        onChangeText={(v) => edit({ sourceApp: v || null })}
        hint="비워 두면 모든 출처. 예: com.kbstar.kbbank"
      />
      <Field
        label="최소 금액 (선택, 포함)"
        value={d.minAmount === null ? "" : String(d.minAmount)}
        editable={!locked}
        keyboardType="number-pad"
        onChangeText={(v) => {
          if (/^\d*$/.test(v)) edit({ minAmount: v ? Number(v) : null });
        }}
      />
      <Field
        label="최대 금액 (선택, 포함)"
        value={d.maxAmount === null ? "" : String(d.maxAmount)}
        editable={!locked}
        keyboardType="number-pad"
        onChangeText={(v) => {
          if (/^\d*$/.test(v)) edit({ maxAmount: v ? Number(v) : null });
        }}
      />
      <Text style={common.body}>요일 (선택 없음 = 매일)</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {["일", "월", "화", "수", "목", "금", "토"].map((name, n) => (
          <Action
            key={name}
            label={`${d.weekdays.includes(n) ? "✓ " : ""}${name}`}
            checked={d.weekdays.includes(n)}
            secondary
            disabled={locked}
            action={() =>
              edit({
                weekdays: d.weekdays.includes(n)
                  ? d.weekdays.filter((v) => v !== n)
                  : [...d.weekdays, n],
              })
            }
          />
        ))}
      </View>
      <Field
        label="시작 시간 (선택, HH:mm, 포함)"
        value={d.startTime ?? ""}
        editable={!locked}
        onChangeText={(v) => edit({ startTime: v || null })}
      />
      <Field
        label="종료 시간 (선택, HH:mm, 미포함)"
        value={d.endTime ?? ""}
        editable={!locked}
        onChangeText={(v) => edit({ endTime: v || null })}
        hint="시간은 양쪽을 함께 입력해요. 22:00~02:00은 시작한 날의 요일 기준이에요. 추정 시각에는 요일·시간 조건을 적용하지 않아요."
      />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Text style={common.body}>앞으로 들어오는 거래에 사용</Text>
        <Switch
          accessibilityLabel="자동분류 규칙 사용"
          disabled={locked}
          value={d.enabled}
          onValueChange={(enabled) => edit({ enabled })}
        />
      </View>
    </>
  );
}
