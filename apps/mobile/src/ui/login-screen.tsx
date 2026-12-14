import { useEffect, useRef, useState } from "react";
import { Alert, Image, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-typography";
import { RememberedEmail } from "../auth/email-preference";
import { secureStorage } from "../auth/secure-storage";
import type { AuthProvider } from "@account-book/contracts";
import logo from "../../assets/auth/login-logo.png";
import {
  AuthButton,
  AuthField,
  AuthFooterLink,
  AuthMessage,
  AuthPage,
  AuthSocialButtons,
} from "./auth-form";

const emailPreference = new RememberedEmail(secureStorage);
type LoginProps = {
  onSubmit(email: string, password: string): Promise<void>;
  error: string | null;
  onSignUp?: () => void;
  onRecovery?: () => void;
  onOAuth?: (provider: AuthProvider) => void;
  providers?: AuthProvider[];
  entryAvailable?: boolean;
  busy?: boolean;
  providersLoading?: boolean;
};

/** Passwords are passed in memory for this request only; no form draft is persisted. */
export function LoginScreen({
  onSubmit,
  error,
  onSignUp,
  onRecovery,
  onOAuth,
  providers = [],
  entryAvailable = false,
  busy = false,
  providersLoading = false,
}: LoginProps) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState("");
  const [pending, setPending] = useState(false),
    [localError, setLocalError] = useState<string | null>(null);
  const submitting = useRef(false);
  const [remember, setRemember] = useState(false);
  const ticket = useRef<number | null>(null),
    typed = useRef(false),
    toggled = useRef(false);
  useEffect(() => {
    let mounted = true;
    void emailPreference
      .read()
      .then((address) => {
        if (!mounted || toggled.current || !address) return;
        if (!typed.current) setEmail(address);
        ticket.current = emailPreference.enable();
        setRemember(true);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);
  function toggleRemember() {
    if (locked) return;
    toggled.current = true;
    if (remember) {
      ticket.current = null;
      void emailPreference
        .disable()
        .catch(() =>
          Alert.alert(
            "저장한 이메일을 삭제하지 못했어요",
            "다시 선택한 뒤 해제해 주세요.",
          ),
        );
    } else ticket.current = emailPreference.enable();
    setRemember(!remember);
  }
  const locked = busy || pending;
  const secondaryLocked = locked || !entryAvailable;
  async function submit() {
    if (busy || submitting.current) return;
    const address = email.trim();
    if (!address || !password) {
      setLocalError(
        !address ? "이메일을 입력해 주세요." : "비밀번호를 입력해 주세요.",
      );
      return;
    }
    submitting.current = true;
    setPending(true);
    setLocalError(null);
    setPassword("");
    const consent = ticket.current;
    try {
      await onSubmit(address, password);
      await emailPreference
        .success(address, consent)
        .catch(() =>
          Alert.alert("이메일을 저장하지 못했어요", "로그인은 완료되었어요."),
        );
    } catch {
      setLocalError("로그인을 완료하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }
  function leave(action: () => void) {
    if (busy || submitting.current || !entryAvailable) return;
    setPassword("");
    setLocalError(null);
    action();
  }
  return (
    <AuthPage layout="login">
      <View style={styles.sections}>
        <Image
          accessibilityLabel="조씨가계부"
          accessible
          source={logo}
          resizeMode="contain"
          style={styles.logo}
        />
        <View style={styles.intro}>
          <Text figmaMetrics accessibilityRole="header" style={styles.title}>
            기록은 자동으로, 관리는 한눈에.
          </Text>
          <Text figmaMetrics style={styles.description}>
            알림 기반 자동 기록으로{"\n"}더 편리하고 스마트한 소비 생활을
            경험하세요.
          </Text>
        </View>
        <View style={styles.form}>
          <View style={styles.fields}>
            <AuthField
              label="이메일"
              placeholder="이메일을 입력해주세요."
              value={email}
              editable={!locked}
              keyboardType="email-address"
              autoComplete="email"
              maxLength={254}
              onChangeText={(value) => {
                typed.current = true;
                setEmail(value);
                setLocalError(null);
              }}
            />
            <View style={styles.passwordGroup}>
              <AuthField
                label="비밀번호"
                placeholder="비밀번호를 입력해주세요."
                value={password}
                editable={!locked}
                secureTextEntry
                autoComplete="current-password"
                returnKeyType="go"
                maxLength={1024}
                onChangeText={(value) => {
                  setPassword(value);
                  setLocalError(null);
                }}
                onSubmitEditing={() => {
                  void submit();
                }}
              />
              {localError || error ? (
                <AuthMessage tone="formError">
                  {localError || error}
                </AuthMessage>
              ) : null}
            </View>
          </View>
          <View style={styles.options}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel="이메일 저장"
              accessibilityHint="이 기기에 이메일만 기억해요. 공용 기기에서는 선택하지 마세요."
              accessibilityState={{ checked: remember, disabled: locked }}
              disabled={locked}
              onPress={toggleRemember}
              style={styles.remember}
            >
              <View style={[styles.circle, remember && styles.activeCircle]}>
                {remember ? <View style={styles.dot} /> : null}
              </View>
              <Text figmaMetrics style={styles.optionLabel}>이메일 저장</Text>
            </Pressable>
            {onRecovery ? (
              <AuthButton
                variant="link"
                recoveryLink
                label="비밀번호를 잊으셨나요?"
                disabled={secondaryLocked}
                onPress={() => leave(onRecovery)}
              />
            ) : null}
          </View>
        </View>
        <AuthButton
          label={pending ? "로그인 확인 중…" : "로그인"}
          busy={pending}
          disabled={locked}
          onPress={() => {
            void submit();
          }}
        />
        {entryAvailable && onOAuth && providers.length ? (
          <AuthSocialButtons
            providers={providers}
            disabled={locked}
            onSelect={(provider) => leave(() => onOAuth(provider))}
          />
        ) : !providersLoading ? (
          <AuthMessage>현재는 이메일로 로그인할 수 있어요.</AuthMessage>
        ) : null}
        {onSignUp ? (
          <AuthFooterLink
            prompt="아직 계정이 없으신가요?"
            label="지금 가입하세요"
            disabled={secondaryLocked}
            onPress={() => leave(onSignUp)}
          />
        ) : null}
      </View>
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  sections: { gap: 40 },
  logo: { width: 214, maxWidth: "100%", height: 72, alignSelf: "center" },
  intro: { gap: 20 },
  title: { fontSize: 24, lineHeight: 35, includeFontPadding: false, fontWeight: "700", color: "#111111" },
  description: { color: "#505050", fontSize: 18, lineHeight: 25, includeFontPadding: false },
  form: { gap: 16 },
  fields: { gap: 24 },
  passwordGroup: { gap: 8 },
  options: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    columnGap: 10,
  },
  remember: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  circle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#969696",
    alignItems: "center",
    justifyContent: "center",
  },
  activeCircle: { borderColor: "#2B46F9" },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#2B46F9" },
  optionLabel: { fontSize: 14, lineHeight: 17, includeFontPadding: false, color: "#526078" },
});
