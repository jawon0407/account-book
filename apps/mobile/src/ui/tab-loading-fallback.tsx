import { ActivityIndicator, StyleSheet, View } from "react-native";
import { colors } from "./theme";

/** No delay or minimum dwell time: the navigation bar remains interactive. */
export function TabLoadingFallback() {
  return <View style={style.page}><ActivityIndicator size="large" color={colors.primary}
    accessible accessibilityRole="progressbar" accessibilityLabel="콘텐츠 불러오는 중" accessibilityLiveRegion="polite" /></View>;
}
const style = StyleSheet.create({
  page: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background },
});
