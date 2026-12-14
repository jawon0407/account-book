import { Animated, StyleSheet, View } from "react-native";
import { Text } from "./app-typography";
import { EXAMPLE_COUNT, useBenefitsSlide } from "./benefits-rotation";
import { colors } from "./theme";

/** Figma 114:938: one quiet notice in Home and Analysis. The label rotates, not the announcement. */
export function BenefitsNotice({
  title,
  variant = "analysis",
}: {
  title: string;
  variant?: "home" | "analysis";
}) {
  const { number, opacity } = useBenefitsSlide();
  const home = variant === "home";
  return (
    <View style={[s.card, home && s.homeCard]}>
      <View style={s.row}>
        <Text
          figmaMetrics
          accessibilityRole="header"
          style={[s.title, home && s.homeTitle]}
        >
          {title}
        </Text>
        <Animated.View style={{ opacity }}>
          <Text
            figmaMetrics
            style={s.sequence}
          >{`예시 소식 ${number}/${EXAMPLE_COUNT}`}</Text>
        </Animated.View>
      </View>
      <Text figmaMetrics style={[s.body, home && s.homeBody]}>
        추후 업데이트 될 예정입니다
      </Text>
    </View>
  );
}
const s = StyleSheet.create({
  card: {
    backgroundColor: colors.tint,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  homeCard: { marginRight: -4 },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    maxWidth: "100%",
    fontSize: 15,
    lineHeight: 18,
    fontWeight: "700",
    color: colors.primary,
    includeFontPadding: false,
  },
  homeTitle: { fontSize: 18, lineHeight: 22 },
  sequence: {
    fontSize: 14,
    lineHeight: 17,
    color: colors.secondary,
    includeFontPadding: false,
  },
  body: {
    fontSize: 17,
    lineHeight: 20,
    fontWeight: "500",
    color: colors.text,
    includeFontPadding: false,
  },
  homeBody: { fontSize: 16, lineHeight: 19 },
});
