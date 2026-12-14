import { Text } from "./app-typography";
import type { ReferenceManagement, ReferenceState } from "../ledger/reference-management";
import { Action, ChoiceField, Field } from "./form-controls";
import { common } from "./theme";

/** @param model 현재 계정/항목의 편집 모델 @param state 현재 입력 snapshot. 생성/수정 범위만 표시한다. */
export function ReferenceEditor({ model, state, onCancel }: { model: ReferenceManagement; state: ReferenceState; onCancel(): void }) {
  const draft = state.draft;
  if (!draft) return null;
  const account = model.scope === "accounts", locked = state.saving || state.blocked;
  const options = account ? [{ id: "bank", name: "은행 계좌" }, { id: "cash", name: "현금" }, { id: "card", name: "카드" }]
    : [{ id: "expense", name: "지출" }, { id: "income", name: "수입" }];
  return <>
    <Text accessibilityRole="header" style={common.title}>{account ? "계좌" : "카테고리"} {draft.original ? "수정" : "만들기"}</Text>
    <Field label={account ? "계좌 이름" : "카테고리 이름"} value={draft.name} maxLength={account ? 80 : 50}
      editable={!locked} onChangeText={name => model.edit({ name })} />
    <ChoiceField label="종류" value={draft.kind} options={options} disabled={locked || draft.original !== null}
      onChange={kind => { if (kind && options.some(option => option.id === kind)) model.edit({ kind: kind as typeof draft.kind }); }} />
    {draft.original ? <Text style={common.secondary}>종류는 바꿀 수 없어요. 이름을 바꿔도 연결된 거래는 유지돼요.</Text> : null}
    {!account && !draft.original ? <ChoiceField label="대분류 (선택하지 않으면 새 대분류)" value={draft.parentId} disabled={locked}
      options={[{id:null,name:"대분류로 만들기"},...state.items.filter(item=>item.kind===draft.kind && item.archivedAt===null && !("parentId" in item && item.parentId)).map(item=>({id:item.id,name:item.name}))]}
      onChange={parentId=>model.edit({parentId})} /> : null}
    {!account ? <Text style={common.secondary}>대·소분류는 생성할 때 정해요. 대분류를 보관하려면 사용 중인 소분류부터 보관해 주세요.</Text> : null}
    {state.error ? <Text accessibilityRole="alert" style={common.error}>{state.error}</Text> : null}
    <Action label={state.saving ? "저장 중…" : "저장"} disabled={locked || !model.changed()} action={() => { void model.save(); }} />
    <Action label={state.blocked ? "닫고 목록 확인" : "취소"} secondary disabled={state.saving} action={onCancel} />
  </>;
}
