import { Platform, type TextStyle } from "react-native";

// Other platforms keep their system family; only the Android build owns these resources.
export function authFont(family: "Noto Sans" | "Inter"): TextStyle | undefined {
  return Platform.OS === "android" ? { fontFamily: family } : undefined;
}
