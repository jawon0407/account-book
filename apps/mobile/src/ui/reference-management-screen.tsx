import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, FlatList, KeyboardAvoidingView, Modal, Platform, View } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ReferenceManagement, ReferenceRow } from "../ledger/reference-management";
import { Action, FormPage } from "./form-controls";
import { ReferenceEditor } from "./reference-editor";
import { common } from "./theme";
import { categoryChoices } from "../ledger/category-label";
import type { Category } from "@account-book/contracts";

/** 계좌/분류 관리의 같은 레이아웃을 재사용한다. 화면을 닫을 때 선택 목록은 부모에서 새로 조회한다. */
export function ReferenceManagementScreen({ model, onClose }: {
  model: ReferenceManagement; onClose(): void;
}) {
  const scope = model.scope;
  const state = useSyncExternalStore(model.subscribe, model.snapshot);
  const [showArchived, setShowArchived] = useState(false);
  useEffect(() => { void model.load(); }, [model]);
  const name = scope === "accounts" ? "계좌" : "카테고리";
  const locked = state.loading || state.saving || !state.loaded;
  function close() {
    if (state.saving) return;
    if (state.draft) {
      if (!model.changed()) { model.cancel(); return; }
      Alert.alert("편집을 닫을까요?", "저장하지 않은 입력은 사라져요. 결과가 불명확했다면 목록에서 먼저 확인해 주세요.", [
        { text: "계속 편집", style: "cancel" }, { text: "목록으로", onPress: () => model.cancel() },
      ]); return;
    }
    onClose();
  }
  function archive(row: ReferenceRow) {
    Alert.alert(`${name}를 보관할까요?`, "새 거래의 선택 목록에서는 숨기지만, 기존 거래와 연결된 내역은 그대로 유지돼요.", [
      { text: "취소", style: "cancel" }, { text: "보관", onPress: () => { void model.archive(row); } },
    ]);
  }
  return <Modal visible animationType="none" onRequestClose={close}>
    <SafeAreaView style={common.page}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {state.draft ? <FormPage><ReferenceEditor model={model} state={state} onCancel={close} /></FormPage> : <>
          <View style={[common.container, { paddingTop: 16, gap: 12 }]}>
            <Action label="장부로 돌아가기" secondary disabled={state.saving} action={close} />
            <Text accessibilityRole="header" style={common.title}>{name} 관리</Text>
            <Text style={common.secondary}>{scope === "accounts" ? "가계부에서 구분할 계좌를 만들어요. 은행 연결이나 실제 잔액 조회는 하지 않아요."
              : "수입·지출 목적에 맞는 분류를 만들어요. 항목을 만들어도 자동분류 규칙은 생기지 않아요."}</Text>
            <Action label={`${name} 만들기`} disabled={locked} action={() => model.begin()} />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Action label={showArchived ? "사용 중만 보기" : "보관 항목 포함"} secondary action={() => setShowArchived(value => !value)} />
              <Action label="목록 새로고침" secondary disabled={state.saving || state.loading} action={() => { void model.load(); }} />
            </View>
            {state.notice ? <Text accessibilityLiveRegion="polite" style={common.secondary}>{state.notice}</Text> : null}
            {state.error ? <Text accessibilityRole="alert" style={common.error}>{state.error}</Text> : null}
          </View>
          <FlatList data={(scope === "categories" ? categoryChoices(state.items as Category[]) : state.items).filter(row => showArchived || row.archivedAt === null)} keyExtractor={row => row.id}
            contentContainerStyle={[common.container, { paddingVertical: 16, gap: 16 }]}
            ListEmptyComponent={<Text style={common.secondary}>{state.loading ? "목록을 불러오는 중…" : !state.loaded ? "목록을 새로 확인해 주세요." : `아직 표시할 ${name}가 없어요.`}</Text>}
            renderItem={({ item }) => <View style={{ gap: 8 }}>
              <Text style={common.body}>{item.name}</Text>
              <Text style={common.secondary}>{kindLabel(item.kind)}{item.archivedAt ? " · 보관됨" : ""}</Text>
              {!item.archivedAt ? <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                <Action label={`${item.name} 수정`} secondary disabled={locked} action={() => model.begin(state.items.find(row=>row.id===item.id))} />
                <Action label={`${item.name} 보관`} secondary disabled={locked} action={() => archive(item)} />
              </View> : null}
            </View>} />
        </>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}
function kindLabel(kind: ReferenceRow["kind"]) {
  return ({ bank: "은행 계좌", cash: "현금", card: "카드", income: "수입", expense: "지출" })[kind];
}
