import { useEffect, useRef, useState } from "react";
import { AppState, Linking, View } from "react-native";
import { Text } from "./app-typography";
import type { SessionManager } from "../auth/session-manager";
import type { PermissionStatus } from "../collector/notification-access";
import { billPort, requestBillDisplay } from "../platform/bill-reminders";
import {
  parseBillTime,
  saveBillTime,
  type BillSettings,
} from "../reminders/bill-actions";
import { Action, Field } from "./form-controls";
import { common } from "./theme";

export function BillSettingsPanel({
  manager,
  collector,
  consent,
  permission,
  zone,
  onResidence,
  refreshAccess,
}: {
  manager: SessionManager;
  collector: number | null;
  consent: number | null;
  permission: PermissionStatus | null;
  zone: string | null;
  onResidence: () => void;
  refreshAccess: () => Promise<void>;
}) {
  const [saved, setSaved] = useState<BillSettings | null>(null),
    [clock, setClock] = useState("09:00");
  const [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [revision, reload] = useState(0);
  const mounted = useRef(false),
    locked = useRef(false);
  const who = manager.notificationConsentScope();
  const user = who?.userId,
    device = who?.deviceId;
  useEffect(() => {
    mounted.current = true;
    const active = AppState.addEventListener("change", (state) => {
      if (state === "active") reload((v) => v + 1);
    });
    return () => {
      active.remove();
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    setReady(false);
    setSaved(null);
    if (billPort && user && device) {
      void billPort
        .preferences(user, device)
        .then((value) => {
          if (!current) return;
          setSaved(value);
          setClock(
            value
              ? [value.hour, value.minute]
                  .map((n) => String(n).padStart(2, "0"))
                  .join(":")
              : "09:00",
          );
          setReady(true);
        })
        .catch(() => {
          if (current) setMessage("기기에 저장한 알림 설정을 읽지 못했어요.");
        });
    }
    return () => {
      current = false;
    };
  }, [user, device, collector, consent, revision]);
  const display = permission?.billReminderDisplay;
  const eligible = !!(
    collector &&
    consent &&
    who &&
    permission?.accessGranted &&
    zone
  );
  const matching = !!(
    saved &&
    saved.userId === user &&
    saved.deviceId === device &&
    saved.collectorVersion === collector &&
    saved.consentVersion === consent
  );
  const effective = !!(
    matching &&
    eligible &&
    saved?.zone === zone &&
    display === "allowed"
  );
  // Re-read only local OS state while a missing job is visible. Do not poll
  // the server or reset a clock the user may be editing.
  useEffect(() => {
    if (!effective || !saved?.schedulePending || !billPort || !user || !device)
      return;
    const port = billPort;
    let live = true;
    let reading = false;
    const timer = setInterval(async () => {
      if (reading || AppState.currentState !== "active") return;
      reading = true;
      try {
        const next = await port.preferences(user, device);
        if (
          live &&
          next?.userId === user &&
          next.deviceId === device &&
          next.collectorVersion === collector &&
          next.consentVersion === consent &&
          next.schedulePending === false
        )
          setSaved(next);
      } catch {
        /* A failed read cannot confirm a reservation. */
      } finally {
        reading = false;
      }
    }, 10000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [effective, saved?.schedulePending, user, device, collector, consent]);
  const requestedTime = parseBillTime(clock);
  const unchangedPendingTime =
    saved?.schedulePending &&
    requestedTime?.hour === saved.hour &&
    requestedTime?.minute === saved.minute;
  async function change(off: boolean) {
    if (!billPort || !who || locked.current || !ready) return;
    const sessionCurrent = manager.billViewGuard();
    const current = () =>
      mounted.current && sessionCurrent() && AppState.currentState === "active";
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      if (off && saved) {
        await billPort.clear(saved);
        if (current())
          setMessage("결제일 알림을 끄고 이 기기의 청구와 예약을 지웠어요.");
      } else if (eligible && collector && consent && parseBillTime(clock)) {
        const scope = {
          userId: who.userId,
          deviceId: who.deviceId,
          collectorVersion: collector,
          consentVersion: consent,
        };
        if (display !== "allowed" || (saved && !matching)) return;
        if (!current()) return;
        const ok = await saveBillTime(
          {
            port: billPort,
            current,
            verify: (s) => manager.verifyReminderAuthority(s),
          },
          scope,
          zone,
          clock,
        );
        if (current())
          setMessage(
            ok === "pending"
              ? ""
              : ok
                ? "결제일 알림 설정을 저장했어요."
                : "설정을 적용하지 못했어요. 표시 권한과 연결 상태를 확인해 주세요.",
          );
      }
    } catch {
      if (current())
        setMessage("설정 결과를 확인하지 못했어요. 다시 확인해 주세요.");
    } finally {
      locked.current = false;
      if (mounted.current) {
        setBusy(false);
        reload((v) => v + 1);
        void refreshAccess();
      }
    }
  }
  const supported = billPort && display && display !== "unsupported";
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header" style={common.title}>
        카드 결제일 알림
      </Text>
      <Text style={common.body}>
        장부 거주 시간대: {zone ?? "설정 확인 필요"}
      </Text>
      <Text style={common.body}>
        알림 표시 권한:{" "}
        {display === "allowed"
          ? "허용됨"
          : display === "blocked"
            ? "차단됨"
            : display === "unsupported"
              ? "미지원"
              : "확인 필요"}
      </Text>
      <Text style={common.secondary}>
        기본값은 꺼짐·오전 9시예요. 예정 금액은 이 기기에만 보관하며, 출금
        내역으로 기록하지 않아요.
      </Text>
      {supported ? (
        <>
          <Text style={common.body}>
            결제일 알림:{" "}
            {!ready
              ? "확인 중"
              : effective
                ? saved?.schedulePending === true
                  ? "시각 저장됨 · 예약 대기"
                  : saved?.schedulePending === false
                    ? "켜짐"
                    : "예약 상태 확인 필요"
                : saved
                  ? "일시 중단됨"
                  : "꺼짐"}
          </Text>
          {effective && saved?.schedulePending ? (
            <Text style={common.secondary}>
              아직 Android에 예약되지 않은 청구가 있어요. 앱을 나갔다 돌아오면
              저장된 시각으로 다시 확인해요.
            </Text>
          ) : null}
          {!eligible ? (
            <Text style={common.secondary}>
              켜려면 장부 거주 시간대, 대표 기기, 수집 동의와 Android 알림
              접근이 필요해요.
            </Text>
          ) : null}
          {display === "blocked" ? (
            <>
              <Text style={common.secondary}>
                먼저 앱 알림 표시를 허용해 주세요. 돌아온 뒤 원하는 시각을
                입력하고 결제일 알림을 켜세요. 권한 허용만으로 켜지지는 않아요.
              </Text>
              <Action
                label="알림 표시 허용 요청"
                secondary
                action={() =>
                  void requestBillDisplay()
                    .then(() => refreshAccess())
                    .catch(() =>
                      setMessage("Android 설정에서 앱 알림을 확인해 주세요."),
                    )
                }
              />
            </>
          ) : null}
          <Field
            label="알림 시각 (24시간, 시:분)"
            value={clock}
            onChangeText={setClock}
            maxLength={5}
            placeholder="09:00"
            editable={ready && !busy && display === "allowed"}
          />
          <Action
            label={matching ? "알림 시각 저장" : "결제일 알림 켜기"}
            action={() => void change(false)}
            disabled={
              !ready ||
              busy ||
              !eligible ||
              display !== "allowed" ||
              !!(saved && !matching) ||
              !requestedTime ||
              !!unchangedPendingTime
            }
          />
          {saved ? (
            <Action
              secondary
              label="결제일 알림 끄기"
              action={() => void change(true)}
              disabled={!ready || busy}
            />
          ) : null}
          {display === "blocked" ? (
            <Action
              secondary
              label="앱 표시 권한 설정 열기"
              action={() =>
                void Linking.openSettings().catch(() =>
                  setMessage("Android 설정에서 앱 알림을 확인해 주세요."),
                )
              }
            />
          ) : null}
          {message ? (
            <Text accessibilityLiveRegion="polite" style={common.body}>
              {message}
            </Text>
          ) : null}
        </>
      ) : (
        <Text style={common.secondary}>
          이 앱 버전에서는 설정할 수 없거나 상태를 확인하는 중이에요.
        </Text>
      )}
      <Action label="장부 거주 시간대 설정" secondary action={onResidence} />
    </View>
  );
}
