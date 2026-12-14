import { useState, type ReactNode } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "./app-typography";
import defaultAvatar from "../../assets/navigation/default-avatar.png";
import { colors } from "./theme";
export { BenefitsNotice } from "./benefits-notice";

export const ink = {
  bg: colors.background,
  paper: colors.surface,
  text: colors.text,
  muted: colors.secondary,
  blue: colors.primary,
  light: colors.tint,
  border: colors.outline,
  old: "#7887AC",
} as const;
export const panelStyles = StyleSheet.create({
  page: { flex: 1, backgroundColor: ink.bg },
  pad: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 28,
    gap: 20,
  },
  group: { gap: 10 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  card: { backgroundColor: ink.paper, borderRadius: 16, padding: 16, gap: 12 },
  lineCard: {
    backgroundColor: ink.paper,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: ink.border,
    padding: 14,
    gap: 12,
  },
  title: { fontSize: 28, lineHeight: 34, includeFontPadding: false, fontWeight: "700", color: ink.text },
  heading: { fontSize: 18, lineHeight: 22, includeFontPadding: false, fontWeight: "700", color: ink.text },
  body: { fontSize: 15, lineHeight: 22, color: ink.text },
  muted: { fontSize: 13, lineHeight: 20, color: ink.muted },
  strong: {
    fontSize: 16,
    lineHeight: 24,
    color: ink.text,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  avatar: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ink.light,
  },
  initial: { fontSize: 23, fontWeight: "700", color: ink.blue },
  tap: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  link: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: ink.blue },
  error: { fontSize: 14, lineHeight: 21, color: colors.error },
});
export const Screen = ({
  children,
  spacing,
  topPadding,
  bottomPadding,
}: {
  children: ReactNode;
  spacing?: number;
  topPadding?: number;
  bottomPadding?: number;
}) => (
  <ScrollView
    style={panelStyles.page}
    contentContainerStyle={[
      panelStyles.pad,
      spacing !== undefined && { gap: spacing },
      topPadding !== undefined && { paddingTop: topPadding },
      bottomPadding !== undefined && { paddingBottom: bottomPadding },
    ]}
    keyboardShouldPersistTaps="handled"
  >
    {children}
  </ScrollView>
);
export const Heading = ({ children }: { children: ReactNode }) => (
  <Text style={panelStyles.heading} accessibilityRole="header">
    {children}
  </Text>
);
export const LinkButton = ({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityState={{ disabled }}
    disabled={disabled}
    style={({ pressed }) => [
      panelStyles.tap,
      { opacity: disabled || pressed ? 0.55 : 1 },
    ]}
    onPress={onPress}
  >
    <Text style={panelStyles.link}>{label}</Text>
  </Pressable>
);
// Read the local owner's photo choice before publishing a complete page.
export async function resolveAvatar(userId: string): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        const { readDeviceProfile } = await import("../profile/device-profile");
        const uri = (await readDeviceProfile(userId))?.photoUri;
        if (!uri?.startsWith("file://")) return null;
        const size = await Image.getSize(uri);
        return size.width > 0 && size.height > 0 ? uri : null;
      })(),
      new Promise<null>(r => { timer = setTimeout(() => r(null), 1000); }),
    ]);
  } catch { return null; }
  finally { if (timer !== undefined) clearTimeout(timer); }
}
export function Initial({
  photoUri,
  name,
  size = 52,
  hasCustomAvatar = false,
}: {
  photoUri: string | null;
  name: string;
  size?: number;
  hasCustomAvatar?: boolean;
}) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const uri = failedUri === photoUri ? null : photoUri;
  const bounds = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[panelStyles.avatar, bounds]}
    >
      {!uri && hasCustomAvatar ? (
        <Text style={panelStyles.initial}>
          {Array.from(name.trim())[0] || "나"}
        </Text>
      ) : (
        <Image
          accessible={false}
          source={uri ? { uri } : defaultAvatar}
          onError={
            uri
              ? () => setFailedUri(uri)
              : undefined
          }
          resizeMode="cover"
          style={bounds}
        />
      )}
    </View>
  );
}
