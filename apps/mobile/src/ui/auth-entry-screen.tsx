import { useEffect, useState, useSyncExternalStore } from "react";
import { BackHandler, Image, StyleSheet, View } from "react-native";
import { Text } from "./app-typography";
import {
  PasswordResetRequestInputSchema,
  PasswordUpdateInputSchema,
  NativeRegistrationNameSchema,
  NativeRegistrationNicknameSchema,
} from "@account-book/contracts";
import { ClientError } from "../api/client-error";
import type { EntryFlow, EntryState } from "../auth/entry-flow";
import signupIllustration from "../../assets/auth/success-illustration.png";
import resetIllustration from "../../assets/auth/reset-illustration.png";
import successCheck from "../../assets/auth/success-check.png";
import {
  AuthButton,
  AuthField,
  AuthFooterLink,
  AuthHeading,
  AuthMessage,
  AuthPage,
  AuthSocialButtons,
} from "./auth-form";
import { LoginScreen } from "./login-screen";

type FormKind = "sign_up" | "recovery" | "password";

/** Linked credentials are held only by this keyed form, never in navigation, analytics or persistence. */
function EntryForm({
  kind,
  entry,
  state,
}: {
  kind: FormKind;
  entry: EntryFlow;
  state: EntryState;
}) {
  const [email, setEmail] = useState(""),
    [name, setName] = useState(""),
    [nickname, setNickname] = useState(""),
    [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState("");
  const [issue, setIssue] = useState<{
    field: "name" | "nickname" | "email" | "password" | "confirmation";
    text: string;
  } | null>(null);
  const signup = kind === "sign_up",
    reset = kind === "password",
    hasPassword = signup || reset;
  const cancel = () => {
    void entry.cancel();
  };
  function submit() {
    if (entry.snapshot().busy || entry.snapshot().screen !== kind) return;
    const address = email.trim();
    const fullName = name.trim();
    const parsedName = NativeRegistrationNameSchema.safeParse(name),
      parsedNickname = NativeRegistrationNicknameSchema.safeParse(nickname);
    if ((signup || (!reset && fullName)) && !parsedName.success) {
      setIssue({ field: "name", text: "이름은 1~50자로 입력해 주세요." });
      return;
    }
    if (signup && !parsedNickname.success) {
      setIssue({ field: "nickname", text: "닉네임은 1~50자로 입력해 주세요." });
      return;
    }
    if (
      !reset &&
      !PasswordResetRequestInputSchema.safeParse({ email: address }).success
    ) {
      setIssue({
        field: "email",
        text: "이메일 주소를 올바르게 입력해 주세요.",
      });
      return;
    }
    if (
      hasPassword &&
      !PasswordUpdateInputSchema.safeParse({ password }).success
    ) {
      setIssue({
        field: "password",
        text: "비밀번호는 12자 이상, 1,024자 이하로 입력해 주세요.",
      });
      return;
    }
    if (hasPassword && confirmation !== password) {
      setIssue({
        field: "confirmation",
        text: "비밀번호가 일치하지 않아요. 다시 입력해 주세요.",
      });
      return;
    }
    setIssue(null);
    setPassword("");
    setConfirmation("");
    if (reset) void entry.finish(password);
    else if (signup && parsedName.success && parsedNickname.success)
      void entry.start({
        purpose: "sign_up",
        name: parsedName.data,
        nickname: parsedNickname.data,
        email: address,
        password,
      });
    else if (kind === "recovery")
      void entry.start({
        purpose: "recovery",
        ...(parsedName.success ? { name: parsedName.data } : {}),
        email: address,
      });
  }
  const busy = state.busy;
  const issueFor = (field: NonNullable<typeof issue>["field"]) =>
    issue?.field === field ? (
      <AuthMessage tone="formError">{issue.text}</AuthMessage>
    ) : null;
  const clearIssue = (field: NonNullable<typeof issue>["field"]) => {
    if (issue?.field === field) setIssue(null);
  };
  return (
    <AuthPage layout="entry">
      <View style={s.sections}>
        <AuthHeading
          title={signup ? "회원가입" : "비밀번호 찾기"}
          caption={signup ? "새로운 계정을 만들어보세요" : undefined}
        />
        <View style={[s.fields, signup && s.signupFields]}>
          {!reset ? (
            <View style={s.fieldGroup}>
              <AuthField
                label="이름"
                placeholder={
                  signup
                    ? "이름을 입력해 주세요"
                    : "가입 시 등록한 이름을 입력해 주세요"
                }
                {...(!signup && {
                  hint: "이름을 등록한 적이 없다면 비워 두세요.",
                })}
                value={name}
                onChangeText={(v) => {
                  setName(v);
                  clearIssue("name");
                }}
                autoComplete="off"
                importantForAutofill="no"
                maxLength={50}
                editable={!busy}
              />
              {issueFor("name")}
            </View>
          ) : null}
          {signup ? (
            <View style={s.fieldGroup}>
              <AuthField
                label="닉네임"
                placeholder="닉네임을 입력해 주세요"
                value={nickname}
                onChangeText={(v) => {
                  setNickname(v);
                  clearIssue("nickname");
                }}
                autoComplete="off"
                importantForAutofill="no"
                maxLength={50}
                editable={!busy}
              />
              {issueFor("nickname")}
            </View>
          ) : null}
          {!reset ? (
            <View style={s.fieldGroup}>
              <AuthField
                label="이메일"
                placeholder="name@example.com"
                value={email}
                onChangeText={(v) => {
                  setEmail(v);
                  clearIssue("email");
                }}
                keyboardType="email-address"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={254}
                editable={!busy}
                returnKeyType={hasPassword ? "next" : "done"}
                onSubmitEditing={hasPassword ? undefined : submit}
              />
              {issueFor("email")}
            </View>
          ) : null}
          {hasPassword ? (
            <>
              <View style={s.fieldGroup}>
                <AuthField
                  label={reset ? "새 비밀번호" : "비밀번호"}
                  value={password}
                  onChangeText={(v) => {
                    setPassword(v);
                    clearIssue("password");
                  }}
                  placeholder="12자 이상 입력해 주세요."
                  accessibilityHint="12자 이상, 1,024자 이하"
                  secureTextEntry
                  revealable
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={1024}
                  editable={!busy}
                />
                {issueFor("password")}
              </View>
              <View style={s.fieldGroup}>
                <AuthField
                  label="비밀번호 확인"
                  value={confirmation}
                  onChangeText={(v) => {
                    setConfirmation(v);
                    clearIssue("confirmation");
                  }}
                  placeholder="비밀번호를 다시 입력해 주세요."
                  secureTextEntry
                  revealable
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={1024}
                  editable={!busy}
                  returnKeyType="done"
                  onSubmitEditing={submit}
                />
                {issueFor("confirmation")}
              </View>
            </>
          ) : null}
          {state.notice ? <AuthMessage>{state.notice}</AuthMessage> : null}
          {state.error ? (
            <AuthMessage tone="formError">{state.error}</AuthMessage>
          ) : null}
        </View>
        <AuthButton
          label={
            busy
              ? "요청 확인 중…"
              : signup
                ? "회원가입"
                : reset
                  ? "확인"
                  : "다음"
          }
          busy={busy}
          disabled={busy}
          onPress={submit}
        />
        {signup && state.providers.length > 0 ? (
          <AuthSocialButtons
            intent="sign_up"
            disabled={busy}
            providers={state.providers}
            onSelect={(provider) => {
              void entry.start({
                purpose: "oauth",
                provider,
                intent: "sign_up",
              });
            }}
          />
        ) : null}
        <View style={s.foot}>
          {signup ? (
            <Text style={s.small}>
              알림 수집은 선택 사항이며 가입만으로 켜지지 않아요.
            </Text>
          ) : null}
          {signup ? (
            <AuthFooterLink
              prompt="계정이 있으신가요?"
              label="로그인하기"
              onPress={cancel}
            />
          ) : (
            <AuthButton
              label="로그인으로 돌아가기"
              variant="link"
              onPress={cancel}
            />
          )}
        </View>
      </View>
    </AuthPage>
  );
}

function Complete({ reset, onLogin }: { reset: boolean; onLogin(): void }) {
  const art = (
    <Image
      accessible={false}
      importantForAccessibility="no"
      source={reset ? resetIllustration : signupIllustration}
      style={s.illustration}
      resizeMode="contain"
    />
  );
  return (
    <AuthPage layout="entry">
      <View style={s.sections}>
        <View style={s.heading}>
          <Image
            accessible={false}
            importantForAccessibility="no"
            source={successCheck}
            style={s.check}
            resizeMode="contain"
          />
          <AuthHeading
            title={reset ? "비밀번호 변경 완료" : "회원가입 완료"}
            caption={
              reset
                ? "비밀번호가 성공적으로 변경되었습니다."
                : "조씨가계부로 자산을 편하게 관리하세요!"
            }
          />
        </View>
        {reset ? null : art}
        <AuthButton label="로그인하기" onPress={onLogin} />
        {reset ? art : null}
      </View>
    </AuthPage>
  );
}

/** Adapts the existing PKCE flow to the Figma entry screens. Sending an email is not success. */
export function AuthEntryScreen({
  entry,
  error,
  onSignIn,
}: {
  entry: EntryFlow;
  error: string | null;
  onSignIn(email: string, password: string): Promise<void>;
}) {
  const state = useSyncExternalStore(entry.subscribe, entry.snapshot);
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (entry.snapshot().screen === "login") return false;
        void entry.cancel();
        return true;
      },
    );
    return () => subscription.remove();
  }, [entry]);
  if (state.screen === "login")
    return (
      <View style={s.page}>
        {state.notice || state.loading || state.busy || !state.available ? (
          <View style={s.status}>
            {state.notice ? <AuthMessage>{state.notice}</AuthMessage> : null}
            {state.busy || state.loading ? (
              <AuthMessage>
                {state.busy
                  ? "인증 요청을 확인하고 있어요…"
                  : "가입·복구 서비스 확인 중…"}
              </AuthMessage>
            ) : null}
            {!state.loading && !state.available ? (
              <AuthButton
                label="가입·복구 서비스 다시 확인"
                variant="link"
                onPress={() => {
                  void entry.restore();
                }}
              />
            ) : null}
          </View>
        ) : null}
        <LoginScreen
          error={state.error ?? error}
          busy={state.busy}
          providersLoading={state.loading}
          entryAvailable={state.available}
          providers={state.providers}
          onSignUp={() => entry.show("sign_up")}
          onRecovery={() => entry.show("recovery")}
          onOAuth={(provider) => {
            void entry.start({ purpose: "oauth", provider, intent: "sign_in" });
          }}
          onSubmit={async (emailValue, passwordValue) => {
            if (entry.snapshot().busy || !(await entry.cancel()))
              throw new ClientError("SESSION_CHANGED");
            await onSignIn(emailValue, passwordValue);
          }}
        />
      </View>
    );
  if (
    state.screen === "signup_complete" ||
    state.screen === "password_complete"
  )
    return (
      <Complete
        reset={state.screen === "password_complete"}
        onLogin={() => {
          void entry.cancel();
        }}
      />
    );
  if (state.screen === "waiting")
    return (
      <AuthPage layout="entry">
        <View style={s.waiting}>
          <AuthHeading
            title="인증 확인"
            caption={state.notice ?? "인증을 시작한 기기에서 계속해 주세요."}
          />
          {state.error ? (
            <AuthMessage tone="error">{state.error}</AuthMessage>
          ) : null}
          {state.busy ? (
            <AuthMessage>인증 결과를 확인하고 있어요…</AuthMessage>
          ) : null}
          <AuthButton
            label="인증 취소하고 로그인으로"
            variant="secondary"
            onPress={() => {
              void entry.cancel();
            }}
          />
        </View>
      </AuthPage>
    );
  return (
    <EntryForm
      key={state.screen}
      kind={state.screen}
      entry={entry}
      state={state}
    />
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#FFFFFF" },
  status: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 480,
    paddingHorizontal: 24,
    paddingTop: 8,
  },
  heading: { alignItems: "center", gap: 14 },
  sections: { gap: 40 },
  waiting: { gap: 24 },
  fields: { gap: 14 },
  signupFields: { gap: 24 },
  fieldGroup: { gap: 8 },
  foot: { alignItems: "center", gap: 4 },
  small: {
    fontSize: 12,
    lineHeight: 18,
    color: "#505050",
    textAlign: "center",
  },
  check: { width: 30, height: 30 },
  illustration: {
    width: "100%",
    maxWidth: 270,
    aspectRatio: 270 / 193,
    alignSelf: "center",
  },
});
