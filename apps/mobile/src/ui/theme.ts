import { StyleSheet } from "react-native";

// Android 네 탭 v0.2 · 11:196 스타일 가이드. 터치 영역은 48dp 이상.
export const colors = {
  background: "#F3F5FA",
  surface: "#FFFFFF",
  primary: "#2844DA",
  tint: "#ECF0FF",
  text: "#162035",
  secondary: "#526078",
  outline: "#DBE1EB",
  error: "#C60600",
  warningSurface: "#FEDCDB",
} as const;
export const cashFlowInk = {
  incomeKrw: colors.primary,
  expenseKrw: "#DA3535",
} as const;
export const common = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  container: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    paddingHorizontal: 16,
  },
  title: {
    color: colors.text,
    fontSize: 24,
    lineHeight: 32,
    fontWeight: "600",
  },
  body: { color: colors.text, fontSize: 16, lineHeight: 24 },
  secondary: { color: colors.secondary, fontSize: 14, lineHeight: 20 },
  button: {
    minHeight: 48,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 24,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: {
    color: colors.surface,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: "600",
  },
  textButton: {
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  link: {
    color: colors.primary,
    fontSize: 14,
    lineHeight: 24,
    fontWeight: "600",
  },
  input: {
    color: colors.text,
    backgroundColor: colors.surface,
    borderColor: colors.outline,
    borderWidth: 1,
    borderRadius: 8,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
  },
  error: { color: colors.error, fontSize: 14, lineHeight: 22 },
});
