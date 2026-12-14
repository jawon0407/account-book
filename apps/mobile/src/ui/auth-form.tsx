import { useEffect, useState, type ReactNode } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type TextInputProps,
} from "react-native";
import { Text, TextInput } from "./app-typography";
import type { AuthProvider } from "@account-book/contracts";
import google from "../../assets/auth/google.png";
import kakao from "../../assets/auth/kakao.png";
import eye from "../../assets/auth/eye.png";
import divider from "../../assets/auth/divider.png";
import { colors, common } from "./theme";
import { authFont } from "./auth-font";

const palette = {
  ink: "#111111",
  muted: "#505050",
  blue: "#2B46F9",
  placeholder: "#6E6E6E",
  border: "#D5D5D5",
} as const;

export function AuthPage({
  children,
  layout = "centered",
}: {
  children: ReactNode;
  layout?: "centered" | "login" | "entry";
}) {
  return (
    <KeyboardAvoidingView
      style={s.page}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          s.scroll,
          layout !== "centered" && s.scrollFromTop,
        ]}
      >
        <View style={s.container}>
          {children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function AuthField({
  label,
  hint,
  revealable = false,
  secureTextEntry,
  editable = true,
  style,
  onFocus,
  onBlur,
  ...props
}: TextInputProps & { label: string; hint?: string; revealable?: boolean }) {
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (!props.value || !editable) setRevealed(false);
  }, [props.value, editable]);
  const canReveal = Boolean(secureTextEntry && revealable);
  return (
    <View style={s.field}>
      <Text figmaMetrics style={[s.label, secureTextEntry && s.passwordLabel, authFont(secureTextEntry ? "Inter" : "Noto Sans")]}>{label}</Text>
      <View style={s.inputTarget}>
        <View
          pointerEvents="none"
          accessible={false}
          style={[s.inputFrame, focused && s.focused]}
        />
        <TextInput
          figmaMetrics
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={palette.placeholder}
          {...props}
          accessibilityLabel={props.accessibilityLabel ?? label}
          accessibilityHint={props.accessibilityHint ?? hint}
          editable={editable}
          secureTextEntry={Boolean(secureTextEntry && !(canReveal && revealed))}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[s.input, secureTextEntry && s.passwordInput, authFont(!props.value && props.autoComplete === "new-password" ? "Noto Sans" : "Inter"), style]}
        />
        {canReveal ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${label} ${revealed ? "숨기기" : "표시"}`}
            accessibilityState={{ disabled: !editable }}
            disabled={!editable}
            style={s.eyeTarget}
            onPress={() => setRevealed((v) => !v)}
          >
            <Image
              source={eye}
              resizeMode="contain"
              accessible={false}
              style={s.eye}
            />
          </Pressable>
        ) : null}
      </View>
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

export function AuthHeading({
  title,
  caption,
}: {
  title: string;
  caption?: string | undefined;
}) {
  return (
    <View style={s.heading}>
      <Text figmaMetrics accessibilityRole="header" style={s.title}>
        {title}
      </Text>
      {caption ? <Text figmaMetrics style={s.caption}>{caption}</Text> : null}
    </View>
  );
}

export function AuthButton({
  label,
  onPress,
  disabled = false,
  busy = false,
  variant = "primary",
  recoveryLink = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  variant?: "primary" | "secondary" | "link";
  recoveryLink?: boolean;
}) {
  const locked = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: locked, busy }}
      disabled={locked}
      onPress={onPress}
      style={({ pressed }) => [
        s.target,
        variant === "link" && s.linkTarget,
        (locked || pressed) && s.dim,
      ]}
    >
      {variant === "link" ? (
        <Text figmaMetrics style={[s.link,recoveryLink && s.recoveryLink,recoveryLink && authFont("Noto Sans")]}>{label}</Text>
      ) : (
        <View
          style={[s.buttonFace, variant === "secondary" && s.secondaryFace]}
        >
          <Text
            figmaMetrics
            style={[
              common.buttonText,
              s.buttonText,
              variant === "secondary" && s.secondaryText,
            ]}
          >
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export function AuthMessage({
  children,
  tone = "notice",
}: {
  children: ReactNode;
  tone?: "error" | "notice" | "formError";
}) {
  return (
    <Text
      accessibilityRole={tone === "notice" ? undefined : "alert"}
      accessibilityLiveRegion="polite"
      style={[
        s.message,
        tone !== "notice" && s.error,
        tone === "formError" && s.formError,
      ]}
    >
      {children}
    </Text>
  );
}

export function AuthFooterLink({
  prompt,
  label,
  onPress,
  disabled = false,
}: {
  prompt: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <View style={s.footerLink}>
      <Text figmaMetrics style={s.footerPrompt}>{prompt}</Text>
      <AuthButton
        label={label}
        variant="link"
        disabled={disabled}
        onPress={onPress}
      />
    </View>
  );
}

const providerNames = {
  google: "Google",
  kakao: "카카오",
  naver: "네이버",
} as const;
const providerIcons = { google, kakao };
export function AuthSocialButtons({
  providers,
  onSelect,
  disabled = false,
  intent = "sign_in",
}: {
  providers: AuthProvider[];
  onSelect: (provider: AuthProvider) => void;
  disabled?: boolean;
  intent?: "sign_in" | "sign_up";
}) {
  if (!providers.length) return null;
  const verb = intent === "sign_in" ? "로그인" : "가입 인증";
  return (
    <View style={s.social}>
      <View style={s.dividerRow}>
        <Image
          source={divider}
          accessible={false}
          resizeMode="stretch"
          style={s.divider}
        />
        <Text
          figmaMetrics
          style={[s.socialCaption,authFont("Noto Sans")]}
        >{`또는 다음으로 ${intent === "sign_in" ? "로그인" : "가입"}`}</Text>
        <Image
          source={divider}
          accessible={false}
          resizeMode="stretch"
          style={s.divider}
        />
      </View>
      <View style={s.providers}>
        {providers.map((provider) => {
          const label = `${providerNames[provider]}로 ${verb}`;
          return (
            <Pressable
              key={provider}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={() => onSelect(provider)}
              style={({ pressed }) => [
                s.provider,
                (disabled || pressed) && s.dim,
              ]}
            >
              {provider === "naver" ? (
                <Text style={s.link}>네이버</Text>
              ) : (
                <Image
                  source={providerIcons[provider]}
                  accessible={false}
                  resizeMode="contain"
                  style={s.providerIcon}
                />
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.surface },
  scroll: { flexGrow: 1, justifyContent: "center" },
  scrollFromTop: { justifyContent: "flex-start" },
  container: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 480,
    paddingHorizontal: 24,
    paddingTop: 28,
    paddingBottom: 42,
    gap: 20,
  },
  heading: { alignItems: "center", gap: 14 },
  title: {
    fontSize: 26,
    lineHeight: 31,
    includeFontPadding: false,
    fontWeight: "700",
    textAlign: "center",
    color: palette.ink,
  },
  caption: {
    fontSize: 16,
    lineHeight: 22,
    includeFontPadding: false,
    textAlign: "center",
    color: palette.muted,
  },
  field: { alignSelf: "stretch", gap: 8 },
  label: {
    color: palette.ink,
    fontWeight: "500",
    fontSize: 16,
    lineHeight: 22,
    includeFontPadding: false,
  },
  inputTarget: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 48,
    marginVertical: -4,
  },
  passwordLabel: { lineHeight: 19 },
  passwordInput: { lineHeight: 19 },
  // 40dp visible border at default scale; the input and eye keep a real 48dp target.
  inputFrame: {
    position: "absolute",
    top: 4,
    bottom: 4,
    left: 0,
    right: 0,
    borderWidth: 1,
    borderColor: palette.border,
    borderRadius: 6,
    backgroundColor: colors.surface,
  },
  focused: { borderColor: palette.blue },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
    color: palette.ink,
    paddingHorizontal: 11,
    paddingVertical: 12,
  },
  eyeTarget: {
    width: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  eye: { width: 20, height: 20 },
  hint: { color: palette.muted, fontSize: 12, lineHeight: 18 },
  target: { minHeight: 48, marginVertical: -3, justifyContent: "center", alignSelf: "stretch" },
  linkTarget: {
    marginVertical: 0,
    alignSelf: "auto",
    maxWidth: "100%",
    minWidth: 48,
    paddingHorizontal: 2,
    alignItems: "center",
  },
  link: {
    color: palette.blue,
    fontSize: 14,
    lineHeight: 21,
    includeFontPadding: false,
    fontWeight: "500",
    textAlign: "center",
  },
  buttonFace: {
    minHeight: 42,
    paddingHorizontal: 20,
    paddingVertical: 7,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 24,
    backgroundColor: palette.blue,
  },
  recoveryLink: {fontWeight:"300", lineHeight:19},
  secondaryFace: {
    backgroundColor: colors.surface,
    borderColor: "#DFDFDF",
    borderWidth: 1,
  },
  buttonText: { fontSize: 18, lineHeight: 27, includeFontPadding: false, fontWeight: "700", textAlign: "center" },
  secondaryText: { color: palette.blue, fontSize: 16 },
  dim: { opacity: 0.55 },
  message: { color: palette.muted, fontSize: 13, lineHeight: 20 },
  error: { color: colors.error },
  formError: {
    textAlign: "right",
    alignSelf: "stretch",
    fontSize: 12,
    lineHeight: 18,
  },
  footerLink: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  footerPrompt: {
    color: palette.muted,
    fontSize: 14,
    lineHeight: 21,
    includeFontPadding: false,
    flexShrink: 1,
  },
  social: { gap: 8, alignItems: "center" },
  dividerRow: {
    flexDirection: "row",
    alignSelf: "stretch",
    justifyContent: "center",
    alignItems: "center",
  },
  socialCaption: {
    flexShrink: 1,
    textAlign: "center",
    width: 143,
    color: "#767676",
    fontSize: 14,
    lineHeight: 19,
    includeFontPadding: false,
  },
  divider: { flexShrink: 1, width: 71, height: 1 },
  providers: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 4,
    justifyContent: "center",
    alignItems: "center",
  },
  provider: {
    minWidth: 48,
    minHeight: 48,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  providerIcon: { width: 32, height: 32 },
});
