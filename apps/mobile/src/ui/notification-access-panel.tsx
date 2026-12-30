import { useState, useSyncExternalStore } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-typography";
import type { NotificationAccess } from "../collector/notification-access";
import type { CollectorEnrollment } from "../collector/collector-enrollment";
import { consentPresentation } from "../collector/notification-consent-copy";
import { NotificationAccessGuide } from "./notification-access-guide";
import { captureDisclosure } from "../collector/capture-disclosure";
import { colors, common } from "./theme";
import {
  AccessConsentDialog,
  type ConsentDialogProps,
} from "./access-consent-dialog";

/** @param model 동의/OS 접근의 현재 상태. @param enrollment 화면·계정 경계를 검증하는 동작 연결. 대표 기기 지정은 별도 화면 구역이 담당한다. */
export function NotificationAccessPanel({
  model,
  enrollment,
}: {
  model: NotificationAccess;
  enrollment: CollectorEnrollment;
}) {
  const state = useSyncExternalStore(model.subscribe, model.snapshot);
  const flow = useSyncExternalStore(enrollment.subscribe, enrollment.snapshot);
  const presentation = consentPresentation(state);
  const busy = presentation.busy || flow.busy;
  const disclosure = captureDisclosure(enrollment.capture);
  const action = disclosure.available ? presentation.primaryAction : presentation.alternateAction;
  const [dialog, setDialog] = useState<ConsentDialogProps | null>(null);

  /** 현재 상태에 맞는 확인 팝업만 연다. 팝업을 열거나 취소하는 것만으로는 저장하지 않는다. */
  function showAccessChoice() {
    const deny = enrollment.prepareWithdrawal();
    if (action === "deny" || action === "settings") {
      Alert.alert(
        action === "deny"
          ? "알림을 거부할까요?"
          : "Android 알림 접근을 확인해 주세요",
        (presentation.canWithdraw
          ? "이 휴대폰의 금융 알림 처리 동의를 철회해요. 대표 기기 지정과 기존 거래는 그대로 유지돼요."
          : state.phase === "ready" && state.consent
            ? "금융 알림 처리에 동의하지 않은 상태지만 Android 알림 접근이 아직 켜져 있어요."
            : "서버 동의 상태를 확인하지 못했어요. 동의 철회가 완료됐다고 표시하지 않으며, 휴대폰의 알림 접근은 직접 끌 수 있어요.") +
          `\n\nAndroid 접근이 켜져 있으면 다음 설정 화면에서 ${disclosure.accessAppName}의 알림 접근을 직접 꺼 주세요. 앱에서 OS 권한을 자동으로 해제할 수는 없어요.`,
        [
          { text: "취소", style: "cancel" },
          {
            text: action === "deny" ? "알림 거부" : "설정 열기",
            style: "destructive",
            onPress: () => {
              void deny();
            },
          },
        ],
        { cancelable: true },
      );
      return;
    }
    if (action !== "allow") return;
    const allow = enrollment.prepareAccessRequest();
    setDialog({
      explanation:
        (presentation.canAccept
          ? disclosure.consent
          : "금융 알림 처리 동의는 이미 저장되어 있어요. Android 알림 접근이 꺼져 있으면 설정에서 직접 허용해 주세요.") +
        "\n\n대표 기기를 따로 지정하고 ‘판독 시작’에서 이번 빌드의 처리 범위를 확인해 주세요." +
        (presentation.canWithdraw
          ? "\n\n‘알림 거부’를 선택하면 서버 동의를 철회해요. 대표 기기 지정과 기존 거래는 유지하며, OS 접근이 켜져 있으면 설정에서 직접 꺼 주세요."
          : presentation.alternateAction === "settings"
            ? "\n\nAndroid 알림 접근은 아직 켜져 있어요. ‘권한 해제 설정’을 누르면 다시 동의하지 않고 설정에서 직접 끌 수 있어요."
            : ""),
      confirmLabel: presentation.canAccept ? "동의하고 계속" : "계속",
      onCancel: () => setDialog(null),
      onConfirm: () => {
        setDialog(null);
        void allow();
      },
      ...(presentation.alternateAction === "none"
        ? {}
        : {
            alternate: {
              label:
                presentation.alternateAction === "deny"
                  ? "알림 거부"
                  : "권한 해제 설정",
              action: () => {
                setDialog(null);
                void deny();
              },
            },
          }),
    });
  }

  return (
    <View style={styles.section}>
      {dialog && <AccessConsentDialog {...dialog} />}
      <Text accessibilityRole="header" style={styles.title}>
        알림 설정
      </Text>
      <Text style={common.body}>{disclosure.accessIntro}</Text>
      <View accessibilityLiveRegion="polite" style={styles.status}>
        <Text style={common.body}>
          알림 여부: {presentation.allowanceLabel}
        </Text>
        {state.permission && !state.permission.available ? (
          <Text style={common.secondary}>새 개발 APK 설치가 필요해요.</Text>
        ) : null}
        {busy ? (
          <Text style={common.secondary}>
            {state.phase === "saving"
              ? "처리 중이에요…"
              : "현재 상태를 확인하고 있어요…"}
          </Text>
        ) : null}
      </View>
      {state.notice ? (
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole={state.phase === "error" ? "alert" : undefined}
          style={state.phase === "error" ? common.error : common.body}
        >
          {state.notice}
        </Text>
      ) : null}
      <View style={styles.permissionActions}>
        <View style={styles.actionColumn}>
          <NotificationAccessGuide mode={enrollment.capture ?? {}} />
        </View>
        {disclosure.available || action !== "none" ? <View style={styles.actionColumn}>
          <Action
            label={
              action === "deny"
                ? "알림 거부"
                : action === "settings"
                  ? "권한 확인"
                  : "알림 허용"
            }
            danger={action === "deny"}
            disabled={busy || action === "none"}
            onPress={showAccessChoice}
          />
        </View> : null}
      </View>
      {disclosure.available ? <Text style={common.secondary}>
        알림 허용과 대표 기기 지정은 별도예요. Android 권한은 설정에서 직접
        선택하며, 돌아오면 실제 상태를 다시 확인해요. 허용하지 않아도 수기
        장부는 사용할 수 있어요.
      </Text> : <Text style={common.secondary}>{disclosure.stop}</Text>}
    </View>
  );
}

/** @param props 상태에서 정한 동작/위험 색상/비활성 여부. 보이는 면만 압축하고 48dp 조작 영역은 보존한다. */
function Action({
  label,
  onPress,
  disabled,
  danger,
}: {
  label: string;
  onPress: () => void;
  disabled: boolean;
  danger: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.touchTarget}
    >
      {({ pressed }) => (
        <View
          style={[
            common.button,
            styles.compactButton,
            danger && styles.danger,
            (disabled || pressed) && styles.dimmed,
          ]}
        >
          <Text style={[common.buttonText, styles.buttonLabel]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}
const styles = StyleSheet.create({
  section: { gap: 16, paddingTop: 16 },
  permissionActions: { flexDirection: "row", alignItems: "center", gap: 12 },
  actionColumn: { flex: 1, minWidth: 0 },
  touchTarget: { minHeight: 48, justifyContent: "center" },
  compactButton: { width: "100%", minHeight: 42, paddingVertical: 9 },
  danger: { backgroundColor: colors.error },
  buttonLabel: { textAlign: "center" },
  title: {
    color: colors.text,
    fontSize: 18,
    lineHeight: 26,
    fontWeight: "600",
  },
  status: { gap: 8 },
  dimmed: { opacity: 0.5 },
});
