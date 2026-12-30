import { preparedTabsFor } from "../src/ledger/prepared-tab-store";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { AppState, Image, Linking, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../src/ui/app-typography";
import { StatusBar } from "expo-status-bar";
import splashLogo from "../assets/auth/splash-logo.png";
import { SafeAreaView } from "react-native-safe-area-context";
import { randomUUID } from "expo-crypto";
import { createRuntime } from "../src/app-runtime";
import type { SessionManager, SessionState } from "../src/auth/session-manager";
import { errorMessage } from "../src/api/client-error";
import { AuthEntryScreen } from "../src/ui/auth-entry-screen";
import { OnboardingScreen } from "../src/ui/onboarding-screen";
import { OptionalProfileEditor } from "../src/ui/optional-profile-editor";
import type { EntryFlow } from "../src/auth/entry-flow";
import { LedgerFlow } from "../src/ui/ledger-flow";
import { ManualWorkspace } from "../src/ledger/manual-workspace";
import { ReferenceWorkspace } from "../src/ledger/reference-workspace";
import { CollectorEnrollment } from "../src/collector/collector-enrollment";
import { androidNotificationAccess, androidCapture, androidBackgroundCapture } from "../src/platform/notification-access";
import { CollectionRuntime } from "../src/collector/collection-runtime";
import { BackgroundRuntime } from "../src/collector/background-runtime";
import { common } from "../src/ui/theme";
import { useLocalSearchParams, useRouter } from "expo-router";
import { billTicket } from "../src/reminders/bill-actions";
import { BillDetailScreen } from "../src/ui/bill-detail-screen";

/** 설정 오류도 앱 크래시 대신 안전한 안내로 보여 준다. 임의 서버 주소 입력 UI는 없다. */
export default function Index() {
  const [runtime] = useState(() => {
    try {
      return { ...createRuntime(), error: null };
    } catch (error) {
      return { manager: null, entry: null, error: errorMessage(error) };
    }
  });
  if (runtime.manager) return <SessionApp manager={runtime.manager} entry={runtime.entry!} />;
  return (
    <SafeAreaView style={common.page}>
        <View style={[common.container, { paddingVertical: 32 }]}>
          <Text accessibilityRole="header" style={common.title}>
            앱 설정 확인
          </Text>
          <Text style={common.error}>{runtime.error}</Text>
        </View>
    </SafeAreaView>
  );
}

/** background에서는 화면/목록을 비우고 같은 계정의 수기 초안만 메모리에 보존한다. */
function SessionApp({ manager, entry }: { manager: SessionManager; entry: EntryFlow }) {
  const state = useSyncExternalStore(manager.subscribe, manager.snapshot);
  return (
    <SafeAreaView style={[common.page, state.status === "starting" && launch.surface]}>
      <SessionContent manager={manager} entry={entry} state={state} />
    </SafeAreaView>
  );
}
const launch = StyleSheet.create({
  surface: { backgroundColor: "#0066FF" },
  content: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#0066FF" },
  logo: { width: 282, maxWidth: "92%", height: 94 },
});
function SessionContent({ manager, entry, state }: { manager: SessionManager; entry: EntryFlow; state: SessionState }) {
  const { bill }=useLocalSearchParams<{bill?:string}>();
  const router=useRouter();
  const closeBill=useCallback(()=>router.replace("/"),[router]);
  const [active, setActive] = useState(AppState.currentState === "active");
  const [error, setError] = useState<string | null>(null);
  const [onboardedUser, setOnboardedUser] = useState<string | null>(null);
  // The external Android photo picker backgrounds this activity. Keep only the
  // same owner's setup editor mounted but hidden through foreground revalidation.
  const [setupUser, setSetupUser] = useState<string|null>(null);
  const [editorUser, setEditorUser] = useState<string|null>(null);
  if (state.status === "signed_out" && onboardedUser !== null) setOnboardedUser(null);
  if (state.status === "ready" && setupUser !== state.userId) setSetupUser(state.userId);
  else if (state.status !== "ready" && state.status !== "verifying" && setupUser !== null) setSetupUser(null);
  if (editorUser && ((state.status !== "ready" && state.status !== "verifying") || (state.status === "ready" && state.userId !== editorUser))) setEditorUser(null);
  const finishOnboarding = useCallback(() => {
    const session = manager.snapshot();
    if (session.status === "ready" && session.userId === setupUser) setOnboardedUser(session.userId);
  }, [manager, setupUser]);
  const [references] = useState(() => new ReferenceWorkspace(manager, randomUUID));
  // OS 설정으로 나가면 화면은 비우지만 명시적 지정 의도만 같은 로그인 경계에서 유지한다.
  const [enrollment] = useState(
    () =>
      new CollectorEnrollment(
        () => manager.notificationConsentScope(),
        manager,
        androidNotificationAccess,
        androidBackgroundCapture
          ? new BackgroundRuntime(() => manager.notificationConsentScope(), manager, androidNotificationAccess, androidBackgroundCapture)
          : androidCapture
            ? new CollectionRuntime(() => manager.notificationConsentScope(), manager, androidNotificationAccess, androidCapture, manager)
            : undefined,
      ),
  );
  const [workspace] = useState(
    () =>
      new ManualWorkspace(
        manager,
        randomUUID,
        () => {
          const now = new Date();
          return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
        },
        () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Seoul",
      ),
  );
  useEffect(() => {
    const unbindRotation = manager.bindCaptureRotation(async () => {
      await enrollment.capture?.stopForCredentialRotation?.();
    });
    const sync = () => {
      workspace.acceptSession(manager.snapshot());
      references.acceptSession(manager.snapshot());
      if (!manager.notificationConsentScope() &&
        !(enrollment.capture?.background && manager.snapshot().status === "verifying"))
        void enrollment.capture?.stop();
    };
    sync();
    const unsubscribe = manager.subscribe(sync);
    const initialized = manager.restore().then(async () => {
      await entry.restore();
      const initialUrl = await Linking.getInitialURL();
      if (initialUrl?.startsWith("account-book-dev://auth-return")) await entry.acceptReturn(initialUrl);
    });
    void initialized.catch(() => setError("로그인 준비를 확인하지 못했어요. 앱을 다시 열어 주세요."));
    const links = Linking.addEventListener("url", ({ url }) => {
      if (url.startsWith("account-book-dev://auth-return")) void initialized.then(() => entry.acceptReturn(url));
    });
    const listener = AppState.addEventListener("change", (next) => {
      if (enrollment.capture?.background) enrollment.capture.setVisible?.(next === "active");
      else if (next !== "active") void enrollment.capture?.stop();
      setActive(next === "active");
      if (
        next === "active" &&
        ["ready", "verifying", "unavailable"].includes(
          manager.snapshot().status,
        )
      ) {
        void manager
          .revalidate()
          .catch((cause) => setError(errorMessage(cause)));
      }
    });
    return () => {
      listener.remove();
      links.remove();
      unbindRotation();
      unsubscribe();
      workspace.dispose();
      references.dispose();
      enrollment.cancel();
      enrollment.stop();
      void enrollment.capture?.stop();
    };
  }, [manager, entry, workspace, enrollment, references]);
  // Keep the native launch surface until restoration resolves. No artificial
  // delay, and no cached private content during a cold or background launch.
  if (state.status === "starting")
    return <View style={launch.content}>
      <StatusBar style="light" />
      <Image accessible accessibilityRole="image" accessibilityLabel="조씨가계부" accessibilityHint="로그인 상태 확인 중"
        source={splashLogo} resizeMode="contain" style={launch.logo} />
    </View>;
  if (setupUser && (onboardedUser !== setupUser || editorUser === setupUser) && (state.status === "verifying" || (state.status === "ready" && state.userId === setupUser))) {
    const shown = active && state.status === "ready";
    return <View style={{flex:1}}><View importantForAccessibility={shown ? "auto" : "no-hide-descendants"} style={{flex:1,display:shown ? "flex" : "none"}}>
      {editorUser === setupUser ? <OptionalProfileEditor key={"edit."+setupUser} editing userId={setupUser} isOwnerReady={() => {
        const current = manager.snapshot(); return current.status === "ready" && current.userId === setupUser;
      }} onDone={() => { preparedTabsFor(manager.snapshot()).invalidate(); workspace.selectTab("profile"); setEditorUser(null); }}/> :
        <OnboardingScreen key={setupUser} userId={setupUser} manager={manager} onDone={finishOnboarding} />}
    </View>{!shown && <Text style={common.secondary}>로그인 상태 확인 중…</Text>}</View>;
  }
  if (!active)
    return (
      <View style={common.container}>
        <Text style={common.title}>Account Book</Text>
      </View>
    );
  if (state.status === "ready" && billTicket(bill))
    return <BillDetailScreen key={state.userId+bill} manager={manager} ticket={bill} onClose={closeBill}/>;
  if (state.status === "ready")
    return (
      <LedgerFlow
        key={state.userId}
        manager={manager}
        workspace={workspace}
        enrollment={enrollment}
        references={references}
        onEditDeviceProfile={(owner) => {
          const current = manager.snapshot();
          if (current.status === "ready" && current.userId === owner) setEditorUser(owner);
        }}
      />
    );
  if (state.status === "signed_out")
    return (
      <AuthEntryScreen
        entry={entry}
        error={error}
        onSignIn={async (email, password) => {
          setError(null);
          try {
            await manager.signIn(email, password);
          } catch (cause) {
            setError(errorMessage(cause));
            throw cause;
          }
        }}
      />
    );
  const recoverable =
    state.status === "storage_error" || state.status === "unavailable";
  return (
    <View style={[common.container, { paddingVertical: 40, gap: 24 }]}>
      <Text style={common.title}>
        {recoverable ? "로그인 상태를 확인해 주세요" : "로그인 상태 확인 중…"}
      </Text>
      {recoverable ? (
        <>
          <Text accessibilityRole="alert" style={common.error}>
            {state.status === "storage_error"
              ? "보안 저장소를 확인하거나 정리하지 못했어요. 로그아웃도 완료되지 않았을 수 있어요. 새 로그인 전에 다시 정리해 주세요."
              : "서버에 연결하지 못했어요. 이전 장부는 표시하지 않아요."}
          </Text>
          <Pressable
            accessibilityRole="button"
            style={common.button}
            onPress={() => {
              void (
                state.status === "storage_error"
                  ? manager.signOut()
                  : manager.revalidate()
              ).catch((cause) => setError(errorMessage(cause)));
            }}
          >
            <Text style={common.buttonText}>
              {state.status === "storage_error"
                ? "저장소 다시 정리"
                : "다시 연결"}
            </Text>
          </Pressable>
          {state.status === "unavailable" ? (
            <Pressable
              accessibilityRole="button"
              style={common.button}
              onPress={() => {
                setError(null);
                void manager
                  .signOut()
                  .catch((cause) => setError(errorMessage(cause)));
              }}
            >
              <Text style={common.buttonText}>이 기기에서 로그아웃</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
