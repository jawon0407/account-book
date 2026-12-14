import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "./app-typography";
import { colors, common } from "./theme";

export type ConsentDialogProps = {
  explanation: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  alternate?: { label: string; action: () => void };
};
export function AccessConsentDialog({
  explanation,
  confirmLabel,
  onCancel,
  onConfirm,
  alternate,
}: ConsentDialogProps) {
  return (
    <Modal transparent animationType="fade" onRequestClose={onCancel}>
      <View style={s.backdrop}>
        <View style={s.dialog} accessibilityViewIsModal>
          <Text figmaMetrics style={s.eyebrow}>자동 기록 설정</Text>
          <Text figmaMetrics accessibilityRole="header" style={s.title}>
            알림을 자동으로 기록할까요?
          </Text>
          <ScrollView
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ gap: 24 }}
          >
            <Text figmaMetrics style={s.explanation}>{explanation}</Text>
            <Text figmaMetrics style={s.supporting}>
              허용하지 않아도 수기로 기록할 수 있어요.
            </Text>
            {alternate && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={alternate.label}
                style={common.textButton}
                onPress={alternate.action}
              >
                <Text style={common.link}>{alternate.label}</Text>
              </Pressable>
            )}
          </ScrollView>
          <View style={s.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="나중에"
              onPress={onCancel}
              style={s.option}
            >
              <View style={[s.buttonFace, s.neutral]}>
                <Text figmaMetrics style={s.neutralLabel}>나중에</Text>
              </View>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
              onPress={onConfirm}
              style={[s.option, s.confirm]}
            >
              <View style={[s.buttonFace, s.primary]}>
                <Text figmaMetrics style={s.primaryLabel}>{confirmLabel}</Text>
              </View>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 22,
    backgroundColor: "#626979",
  },
  dialog: {
    width: "100%",
    maxWidth: 430,
    maxHeight: "86%",
    borderRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 20,
    gap: 24,
    backgroundColor: colors.surface,
  },
  eyebrow: { color: colors.primary, fontWeight: "700", fontSize: 15, lineHeight: 18, includeFontPadding: false },
  title: { color: colors.text, fontWeight: "700", fontSize: 23, lineHeight: 28, includeFontPadding: false },
  explanation: { color: colors.text, fontSize: 17, lineHeight: 20, includeFontPadding: false },
  supporting: { color: colors.secondary, fontSize: 15, lineHeight: 18, includeFontPadding: false },
  actions: { flexDirection: "row", gap: 12, marginTop: -8, flexWrap: "wrap" },
  option: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: "center",
  },
  confirm: { flexGrow: 1, flexBasis: 160 },
  buttonFace: {
    minHeight: 32,
    paddingHorizontal: 20,
    paddingVertical: 6,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  neutral: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outline,
  },
  primary: { backgroundColor: colors.primary },
  neutralLabel: { color: colors.secondary, fontSize: 15, lineHeight: 18, includeFontPadding: false, fontWeight: "500" },
  primaryLabel: { color: colors.surface, fontSize: 15, lineHeight: 18, includeFontPadding: false, fontWeight: "500" },
});
