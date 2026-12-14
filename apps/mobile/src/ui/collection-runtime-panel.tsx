import { useState, useSyncExternalStore } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "./app-typography";
import type { CaptureController } from "../collector/background-runtime";
import { bankPilotChoices, captureDisclosure } from "../collector/capture-disclosure";
import { colors, common } from "./theme";

type PilotOption = { label: string; confirm: () => Promise<void> | void };

/** Android's Alert fits only three buttons, including cancellation. */
export function BankPilotStartDialog({ explanation, options, onCancel }: {
  explanation: string;
  options: readonly PilotOption[];
  onCancel: () => void;
}) {
  return <Modal transparent animationType="fade" onRequestClose={onCancel}>
    <View style={styles.backdrop}>
      <View accessibilityViewIsModal style={styles.dialog}>
        <Text accessibilityRole="header" style={styles.title}>어느 앱의 입출금을 시험할까요?</Text>
        <ScrollView style={styles.dialogScroll} contentContainerStyle={styles.dialogContent}>
          <Text style={common.body}>{explanation}</Text>
          {options.map(({ label, confirm }) => (
            <Pressable key={label} accessibilityRole="button" accessibilityLabel={label}
              style={[common.button, styles.dialogButton]} onPress={() => { onCancel(); void confirm(); }}>
              <Text style={common.buttonText}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Pressable accessibilityRole="button" accessibilityLabel="취소"
          style={[common.textButton, styles.dialogButton]} onPress={onCancel}>
          <Text style={common.link}>취소</Text>
        </Pressable>
      </View>
    </View>
  </Modal>;
}

/** 허용 여부와 실행 여부를 분리한다. 원문/거래 저장 성공으로 오해할 표현은 쓰지 않는다. */
export function CollectionRuntimePanel({ model, disabled, onResidence }: { model: CaptureController; disabled: boolean; onResidence: () => void }) {
  const state = useSyncExternalStore(model.subscribe, model.snapshot);
  const [pilotOptions, setPilotOptions] = useState<readonly PilotOption[] | null>(null);
  const stopping = state.phase === "stopping";
  const active = state.phase === "running" || state.phase === "checking" || stopping;
  const buttonDisabled = stopping || (disabled && !active);
  const last = state.result?.last;
  const disclosure = captureDisclosure(model);
  function start() {
    if (model.background && model.syntheticOnly === false) {
      setPilotOptions(bankPilotChoices.map(({ source, label }) => ({
        label: `${label} 시험 시작`,
        confirm: model.prepareStart(source),
      })));
      return;
    }
    const confirm = model.prepareStart();
    Alert.alert("새 알림 판독을 시작할까요?", disclosure.start, [
      { text: "취소", style: "cancel" }, { text: "판독 시작", onPress: () => { void confirm(); } },
    ]);
  }
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.title}>알림 판독 확인</Text>
    <Text style={common.body}>상태: {state.phase === "running" ? (model.background ? "백그라운드 판독 중" : "이 화면에서 판독 중") : state.phase === "checking" ? "시작 조건 확인 중" : stopping ? "중지 확인 중" : state.phase === "error" ? "확인 필요" : "중지됨"}</Text>
    <Text style={common.secondary}>{disclosure.scope} {disclosure.lifecycle}</Text>
    {state.checkpoint ? <Text style={common.body}>마지막 처리 단계: {state.checkpoint}</Text> : null}
    {state.notice ? <Text accessibilityRole="alert" style={common.error}>{state.notice}</Text> : null}
    {state.recovery === "residence" ? <Pressable accessibilityRole="button" onPress={onResidence} style={common.textButton}>
      <Text style={common.link}>거주 기준 설정</Text>
    </Pressable> : null}
    {state.result ? <Text style={common.body}>판독 {state.result.parsed}건 · 형식 확인 필요 {state.result.unrecognized}건</Text> : null}
    {state.result && state.result.unrecognized > 0 ? <Text style={common.secondary}>입출금으로 보이지만 형식을 확인할 수 없어 저장하지 않은 알림이 있어요. 은행 내역과 장부를 비교한 뒤 빠진 거래만 수기로 작성해 주세요.</Text> : null}
    {state.stored ? <Text accessibilityLiveRegion="polite" style={common.body}>이번 실행에서 거래 저장 확인 {state.stored}건</Text> : null}
    {last ? <View style={styles.preview}>
      <Text style={common.body}>{last.direction === "income" ? "입금" : "출금"} {last.amount.toLocaleString("ko-KR")}원 · {last.counterparty}</Text>
      <Text style={common.secondary}>{last.accountHint} · 알림에 적힌 시각 {last.localTime || "확인 필요"}</Text>
      <Text style={common.secondary}>기기 미리보기예요. 연도·시간대·계좌 연결은 확정 전이며, 저장 확인 건수는 별도로 표시해요.</Text>
    </View> : null}
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: buttonDisabled }}
      disabled={buttonDisabled} onPress={active ? () => { void model.stop(); } : start}
      style={[common.button, active && styles.stop, buttonDisabled && styles.dimmed]}>
      <Text style={common.buttonText}>{stopping ? "중지 확인 중" : active ? "판독 중지" : "판독 시작"}</Text>
    </Pressable>
    {pilotOptions && !active && !disabled ? <BankPilotStartDialog explanation={disclosure.start}
      options={pilotOptions} onCancel={() => setPilotOptions(null)} /> : null}
  </View>;
}
const styles = StyleSheet.create({ section: { gap: 12, paddingTop: 24 },
  title: { color: colors.text, fontSize: 18, lineHeight: 26, fontWeight: "600" },
  preview: { gap: 8 }, stop: { backgroundColor: colors.error }, dimmed: { opacity: 0.5 },
  backdrop: { flex: 1, justifyContent: "center", alignItems: "center", padding: 22, backgroundColor: "#626979" },
  dialog: { width: "100%", maxWidth: 430, maxHeight: "88%", padding: 20, gap: 16, borderRadius: 20, backgroundColor: colors.surface },
  dialogScroll: { flexShrink: 1 },
  dialogContent: { gap: 12 },
  dialogButton: { minHeight: 48, justifyContent: "center" },
});
