import { useEffect, useState } from "react";
import { AppState, BackHandler, ScrollView } from "react-native";
import { Text } from "./app-typography";
import type { SessionManager } from "../auth/session-manager";
import { billPort } from "../platform/bill-reminders";
import { readBillDetail, type BillRow } from "../reminders/bill-actions";
import { Action } from "./form-controls";
import { common } from "./theme";

/** No bill data is cached on navigation or in route parameters. A short view expires even offline. */
export function BillDetailScreen({
  manager,
  ticket,
  onClose,
}: {
  manager: SessionManager;
  ticket: string;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<BillRow[] | null>(null),
    [loading, setLoading] = useState(true),
    [revision, retry] = useState(0);
  useEffect(() => {
    let alive = true;
    const sessionCurrent = manager.billViewGuard();
    const current = () =>
      alive && sessionCurrent() && AppState.currentState === "active";
    const hide = () => {
      alive = false;
      setRows(null);
      setLoading(false);
    };
    const focus = AppState.addEventListener("blur", hide);
    const state = AppState.addEventListener("change", (s) => {
      if (s !== "active") hide();
    });
    const timeout = setTimeout(hide, 15000);
    const scope = manager.notificationConsentScope();
    setRows(null);
    setLoading(true);
    void (async () => {
      try {
        if (!billPort || !scope || !current()) return;
        const saved = await billPort.preferences(scope.userId, scope.deviceId);
        if (!saved || !current()) return;
        const result = await readBillDetail(
          {
            port: billPort,
            current,
            verify: (s) => manager.verifyReminderAuthority(s),
          },
          saved,
          ticket,
        );
        if (current()) setRows(result);
      } catch {
        if (current()) setRows(null);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
      clearTimeout(timeout);
      focus.remove();
      state.remove();
    };
  }, [manager, ticket, revision]);
  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);
  return (
    <ScrollView style={common.page} contentContainerStyle={common.container}>
      <Text accessibilityRole="header" style={common.title}>
        오늘의 카드 결제 예정
      </Text>
      <Text style={common.secondary}>
        실제 출금 내역이 아니며 장부 합계에는 포함되지 않아요.
      </Text>
      {rows &&
      rows.some((r, i) =>
        rows
          .slice(0, i)
          .some((other) => other.issuer === r.issuer && other.day === r.day),
      ) ? (
        <Text style={common.body}>
          같은 카드사의 안내가 여러 건이에요. 동일한 청구인지 카드 명세서에서
          확인해 주세요.
        </Text>
      ) : null}
      {rows ? (
        rows.map((r, i) => (
          <Text key={i} style={common.body}>
            {r.issuer} · {r.day} ·{" "}
            {r.amount.replace(/\B(?=(\d{3})+(?!\d))/gu, ",")}원
          </Text>
        ))
      ) : (
        <Text accessibilityLiveRegion="polite" style={common.body}>
          {loading
            ? "로그인과 알림 권한을 확인하고 있어요."
            : "지금은 상세를 표시할 수 없어요. 연결 상태와 결제일을 확인해 주세요."}
        </Text>
      )}
      {!rows && !loading ? (
        <Action label="상세 다시 확인" action={() => retry((v) => v + 1)} />
      ) : null}
      <Action secondary label="장부로 돌아가기" action={onClose} />
    </ScrollView>
  );
}
