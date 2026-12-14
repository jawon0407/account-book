import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Switch, View } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Transaction } from "@account-book/contracts";
import type { SessionManager } from "../auth/session-manager";
import { ClientError, errorMessage } from "../api/client-error";
import { buildTimeCorrection } from "../ledger/transaction-time-review";
import { Action, Field, FormPage } from "./form-controls";
import { common } from "./theme";

/** @param row 편집 시작 당시 snapshot. @param manager 같은 계정의 인증 경계. 정정은 새 거래가 아닌 버전 지정 PATCH다. */
export function TransactionTimeReviewScreen({ row, manager, onClose, onSaved }: {
  row: Transaction; manager: SessionManager; onClose(): void; onSaved(): void;
}) {
  // 장부 날짜는 거주 기준이므로 발생 지역 날짜의 기본값으로 추측하지 않는다.
  const [date, setDate] = useState(""), [clock, setClock] = useState("");
  const [zone, setZone] = useState(row.time?.sourceTimeZone ?? "");
  const [dateOnly, setDateOnly] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [blocked, setBlocked] = useState(false);
  const pending = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function save() {
    if (pending.current || blocked) return;
    let input;
    try { input = buildTimeCorrection(row.version, { date, clock, zone, dateOnly }); }
    catch { setError("날짜·시각·시간대를 확인해 주세요. 겹치거나 존재하지 않는 시각은 선택하지 않아요. 불확실하면 날짜만 지정할 수 있어요."); return; }
    pending.current = true; setBusy(true); setError("");
    try {
      await manager.updateTransaction(row.id, input);
      if (alive.current) onSaved();
    } catch (cause) {
      if (!alive.current) return;
      if (cause instanceof ClientError && cause.code === "LEDGER_TIME_SETUP_REQUIRED") {
        setError("장부의 거주 시간대를 먼저 설정해 주세요. PC의 프로필 설정에서 지정할 수 있어요.");
      } else if (cause instanceof ClientError && cause.code === "LEDGER_TIME_REVIEW_REQUIRED") {
        setError("거주 시간대 변경 경계에 걸린 시각이에요. 날짜만 지정하거나 거래 시각을 다시 확인해 주세요.");
      } else {
        // 성공 후 응답만 끊겼을 수 있으므로 PATCH를 자동 재전송하지 않는다.
        setBlocked(true);
        setError(cause instanceof ClientError && cause.code === "LEDGER_VERSION_CONFLICT"
          ? "다른 곳에서 이 거래를 수정했어요. 닫고 최신 내역을 확인해 주세요."
          : `${errorMessage(cause)} 닫고 최신 내역을 확인한 뒤 다시 열어 주세요.`);
      }
    } finally { pending.current = false; if (alive.current) setBusy(false); }
  }
  return <Modal visible animationType="none" onRequestClose={() => { if (!pending.current) onClose(); }}>
    <SafeAreaView style={common.page}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <FormPage>
          <Text accessibilityRole="header" style={common.title}>거래 시각 확인</Text>
          <Text style={common.body}>{row.counterpartyName ?? "거래 상대 미확인"}</Text>
          <Text style={common.secondary}>{row.time?.source === "device_received"
            ? "알림 수신 시각으로 추정한 기록이에요. 실제 거래 시각을 확인해 주세요."
            : "이 거래의 날짜와 시각만 정정해요. 금액·계좌·카테고리는 유지돼요."}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={[common.body, { flex: 1 }]}>시각을 지우고 날짜만 지정</Text>
            <Switch accessibilityLabel="시각을 지우고 날짜만 지정" value={dateOnly} disabled={busy || blocked} onValueChange={value => { setDateOnly(value); setDate(value ? row.occurredOn : ""); }} />
          </View>
          <Field label={dateOnly ? "장부 날짜" : "발생 지역 날짜"} hint="예: 2026-11-03" value={date} maxLength={10} editable={!busy && !blocked} onChangeText={setDate} />
          {!dateOnly && <>
            <Field label="발생 시각 (24시간)" hint="예: 15:53" value={clock} maxLength={5} editable={!busy && !blocked} onChangeText={setClock} />
            <Field label="발생 지역 시간대" hint="예: Asia/Seoul, America/New_York" autoCapitalize="none" value={zone} maxLength={128} editable={!busy && !blocked} onChangeText={setZone} />
            <Text style={common.secondary}>장부 날짜는 거래 당시 거주 시간대를 기준으로 서버에서 계산해요. 휴대폰의 현재 지역으로 바꾸지 않아요.</Text>
          </>}
          {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={common.error}>{error}</Text> : null}
          <Action label={busy ? "저장 중…" : "시각 확인 완료"} disabled={busy || blocked} action={() => { void save(); }} />
          <Action secondary label={blocked ? "닫고 목록 확인" : "취소"} disabled={busy} action={onClose} />
        </FormPage>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </Modal>;
}
