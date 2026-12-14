import { useEffect, useRef, useState } from "react";
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import {
  analysisPeriods,
  type AnalysisMode,
} from "../ledger/dashboard-analysis-model";
import previousPeriodIcon from "../../assets/navigation/register-prev.png";
import nextPeriodIcon from "../../assets/navigation/register-next.png";
import { Text, usePreferenceScale } from "./app-typography";
import { colors } from "./theme";

type Anchor = { x: number; y: number; width: number; height: number };
const modes: AnalysisMode[] = ["week", "month", "year"];

export function AnalysisPeriodSelector({
  mode,
  label,
  onStep,
  onSelect,
}: {
  mode: AnalysisMode;
  label: string;
  onStep: (step: number) => void;
  onSelect: (mode: AnalysisMode) => void;
}) {
  const triggerFace = useRef<View>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const { width, height, fontScale } = useWindowDimensions();
  const scale = fontScale * usePreferenceScale();
  useEffect(() => {
    setAnchor(null);
  }, [width, height, scale]);
  function open() {
    triggerFace.current?.measureInWindow((x, y, w, h) => {
      if (w > 0 && h > 0) setAnchor({ x, y, width: w, height: h });
    });
  }
  const gutter = 8;
  const menuWidth = Math.min(
    Math.max(112, 76 * scale, anchor?.width ?? 0),
    width - 2 * gutter,
  );
  const left = Math.max(
    gutter,
    Math.min(
      (anchor?.x ?? 0) + (anchor?.width ?? 0) - menuWidth,
      width - menuWidth - gutter,
    ),
  );
  const top = (anchor?.y ?? 0) + (anchor?.height ?? 0) + 4;
  const space = height - top - gutter;
  // Prefer below and scroll its choices; use the space above only if not even
  // one row fits below the anchor (short landscape windows/large type).
  const placement =
    anchor && space < 48 && anchor.y > space
      ? {
          bottom: Math.max(gutter, height - anchor.y + 4),
          maxHeight: Math.max(1, anchor.y - gutter - 4),
        }
      : { top, maxHeight: Math.max(1, space) };
  const unit = analysisPeriods[mode];
  return (
    <View style={s.row}>
      <View style={s.navigation}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={"이전 " + unit}
          onPress={() => onStep(-1)}
          style={s.step}
        >
          <Image
            source={previousPeriodIcon}
            accessible={false}
            style={s.icon}
          />
        </Pressable>
        <Text figmaMetrics accessibilityLiveRegion="polite" style={s.title}>
          {label}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={"다음 " + unit}
          onPress={() => onStep(1)}
          style={s.step}
        >
          <Image source={nextPeriodIcon} accessible={false} style={s.icon} />
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={"분석 기간, " + unit}
        accessibilityState={{ expanded: !!anchor }}
        onPress={open}
        style={s.trigger}
      >
        <View ref={triggerFace} collapsable={false} style={s.face}>
          <Text figmaMetrics style={s.controlLabel}>
            {unit}
          </Text>
        </View>
      </Pressable>
      {/* Match the app's edge-to-edge window origin used by measureInWindow. */}
      {anchor && (
        <Modal
          visible
          transparent
          statusBarTranslucent
          navigationBarTranslucent
          animationType="none"
          onRequestClose={() => setAnchor(null)}
        >
          <View
            style={s.overlay}
            accessibilityViewIsModal
            onAccessibilityEscape={() => setAnchor(null)}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="기간 선택 닫기"
              style={StyleSheet.absoluteFill}
              onPress={() => setAnchor(null)}
            />
            <View style={[s.menu, { left, width: menuWidth }, placement]}>
              <ScrollView bounces={false}>
                {modes.map((value) => (
                  <Pressable
                    key={value}
                    accessibilityRole="menuitem"
                    accessibilityLabel={analysisPeriods[value]}
                    accessibilityState={{ selected: mode === value }}
                    onPress={() => {
                      setAnchor(null);
                      onSelect(value);
                    }}
                    style={[s.option, mode === value && s.selectedOption]}
                  >
                    <Text
                      figmaMetrics
                      style={[
                        s.controlLabel,
                        mode === value && s.selectedLabel,
                      ]}
                    >
                      {analysisPeriods[value]}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 8,
    minHeight: 48,
    // Extend the containing hit region into the card's 16dp inset too.
    marginLeft: -13,
  },
  navigation: {
    minWidth: 0,
    maxWidth: "100%",
    flexGrow: 1,
    flexBasis: 174,
    flexDirection: "row",
    alignItems: "center",
  },
  step: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: "center",
    alignItems: "center",
  },
  icon: { width: 22, height: 22 },
  title: {
    fontSize: 22,
    lineHeight: 33,
    // Each touch target adds 13dp on either side of the 22dp icon;
    // reserve the frame's 8dp visible gap to the adjacent label.
    marginHorizontal: -5,
    fontWeight: "700",
    textAlign: "center",
    color: colors.text,
    flexShrink: 1,
    minWidth: 0,
    includeFontPadding: false,
  },
  trigger: {
    minWidth: 48,
    minHeight: 48,
    marginLeft: "auto",
    justifyContent: "center",
  },
  face: {
    minHeight: 35,
    minWidth: 52,
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: 16,
    paddingHorizontal: 12,
    justifyContent: "center",
  },
  controlLabel: {
    fontSize: 14,
    lineHeight: 21,
    fontWeight: "400",
    includeFontPadding: false,
    color: colors.secondary,
  },
  overlay: { flex: 1 },
  menu: {
    position: "absolute",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: 12,
    overflow: "hidden",
    elevation: 4,
  },
  option: {
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  selectedOption: { backgroundColor: colors.tint },
  selectedLabel: { color: colors.primary, fontWeight: "700" },
});
