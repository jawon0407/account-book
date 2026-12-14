import {
  createContext,
  useContext,
  useSyncExternalStore,
  type ComponentProps,
} from "react";
import {
  Text as NativeText,
  TextInput as NativeInput,
  StyleSheet,
  type StyleProp,
  type TextStyle,
} from "react-native";
import {
  fontFactor,
  textPreferences,
  type TextSizePreference,
} from "../platform/text-size-preference";
import { baseFontIncrement, brandFont } from "./brand-font";

const defaultSize = 14;
const InlineText = createContext(false);
const useSavedSize = () =>
  useSyncExternalStore(textPreferences.subscribe, textPreferences.snapshot);

/** User enlargement only: a chart's design coordinates already assume the base type size. */
export function usePreferenceScale() {
  return fontFactor(useSavedSize());
}

/** Approximate the effective size of a typical label for responsive layout thresholds. */
export function useAppScale() {
  return (
    (usePreferenceScale() * (defaultSize + baseFontIncrement)) / defaultSize
  );
}

function scaled(
  style: StyleProp<TextStyle>,
  preference: TextSizePreference,
  inline = false,
  figmaMetrics = false,
): StyleProp<TextStyle> {
  const factor = fontFactor(preference);
  // Measured screens already specify the final design size. Keep OS and app
  // enlargement, but never add the historic +2 Android migration twice.
  const increment = figmaMetrics ? 0 : baseFontIncrement;
  const face = inline ? undefined : brandFont;
  if (!increment && factor === 1) return [face, style];
  const base = StyleSheet.flatten(style) ?? {};
  // Let native inline spans inherit their parent's already scaled face, size and leading.
  if (inline && base.fontSize == null) return style;
  const previous = base.fontSize ?? defaultSize;
  const fontSize =
    previous > 0 ? Math.round((previous + increment) * factor) : 0;
  // Scale the existing line box with the actual glyph size. Native applies OS accessibility
  // scaling to both independently; a pixel ratio or an OS fontScale multiplier here would double it.
  const line =
    typeof base.lineHeight === "number" && previous > 0
      ? {
          lineHeight: increment
            ? Math.ceil((base.lineHeight * fontSize) / previous)
            : Math.round(base.lineHeight * factor),
        }
      : {};
  return [face, style, { fontSize, ...line }];
}

type TextProps = ComponentProps<typeof NativeText> & {
  previewSize?: TextSizePreference;
  figmaMetrics?: boolean;
};
export function Text({ style, previewSize, children, figmaMetrics, ...props }: TextProps) {
  const saved = useSavedSize();
  const inline = useContext(InlineText);
  return (
    <NativeText {...props} style={scaled(style, previewSize ?? saved, inline, figmaMetrics)}>
      {inline ||
      typeof children === "string" ||
      typeof children === "number" ? (
        children
      ) : (
        <InlineText.Provider value>{children}</InlineText.Provider>
      )}
    </NativeText>
  );
}
export function TextInput({
  style,
  figmaMetrics,
  ...props
}: ComponentProps<typeof NativeInput> & { figmaMetrics?: boolean }) {
  const saved = useSavedSize();
  return <NativeInput {...props} style={scaled(style, saved, false, figmaMetrics)} />;
}
