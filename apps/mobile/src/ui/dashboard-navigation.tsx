import { Image, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-typography";
import homeIcon from "../../assets/navigation/home.png";
import ledgerIcon from "../../assets/navigation/ledger.png";
import analysisIcon from "../../assets/navigation/analysis.png";
import profileIcon from "../../assets/navigation/profile.png";
import type { DashboardTab } from "../ledger/manual-workspace";
import { colors } from "./theme";

const destinations = [
  {
    id: "home",
    label: "홈",
    icon: homeIcon,
  },
  {
    id: "ledger",
    label: "장부",
    icon: ledgerIcon,
  },
  {
    id: "analysis",
    label: "분석",
    icon: analysisIcon,
  },
  {
    id: "profile",
    label: "내 정보",
    icon: profileIcon,
  },
] as const;

export function DashboardNavigation({
  active,
  onSelect,
}: {
  active: DashboardTab;
  onSelect: (tab: DashboardTab) => void;
}) {
  return (
    <View accessibilityRole="tablist" style={styles.bar}>
      {destinations.map(({ id, label, icon }) => {
        const selected = id === active;
        const color = selected ? colors.primary : colors.secondary;
        return (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            onPress={() => onSelect(id)}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}
          >
            <Image
              accessible={false}
              source={icon}
              resizeMode="contain"
              style={[styles.icon, { tintColor: color }]}
            />
            <Text
              figmaMetrics
              style={[
                styles.label,
                { color, fontWeight: selected ? "700" : "500" },
              ]}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: colors.outline,
    backgroundColor: colors.surface,
  },
  item: {
    flex: 1,
    minWidth: 0,
    minHeight: 60,
    paddingVertical: 7,
    paddingHorizontal: 2,
    gap: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  icon: { width: 24, height: 24 },
  label: {
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
    textAlign: "center",
  },
  pressed: { opacity: 0.65 },
});
