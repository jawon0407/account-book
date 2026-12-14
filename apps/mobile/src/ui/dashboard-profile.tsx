import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Alert, Image, KeyboardAvoidingView, Modal, Pressable, ScrollView, useWindowDimensions, View, StyleSheet } from "react-native";
import { Text, TextInput, useAppScale } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Profile } from "@account-book/contracts";
import { ClientError, errorMessage } from "../api/client-error";
import type { SessionManager } from "../auth/session-manager";
import { profileNicknameUpdate } from "./dashboard-home-model";
import {
  Heading,
  Initial, resolveAvatar,
  ink,
  LinkButton,
  panelStyles as s,
  Screen,
} from "./dashboard-panels";
import { common } from "./theme";
import { initialResidence, ResidenceFields, validResidence } from "./residence-fields";
import bell from "../../assets/navigation/profile-bell.png";
import mail from "../../assets/navigation/profile-mail.png";
import helpIcon from "../../assets/navigation/profile-help.png";
import settings from "../../assets/navigation/profile-settings.png";
import desktop from "../../assets/navigation/profile-desktop.png";
import notice from "../../assets/navigation/profile-notice.png";
import next from "../../assets/navigation/profile-next.png";

import { preparedTabsFor } from "../ledger/prepared-tab-store";
import { usePreparedTab } from "./use-prepared-tab";
import { TabLoadingFallback } from "./tab-loading-fallback";

type Props = {
  manager: SessionManager;
  onCollector: () => void;
  onSettings: () => void;
  onProfileSaved: (value:Profile) => void;
  onEditDeviceProfile: (userId: string) => void;
};
export function ProfileTab(props: Props) {
  const session = useSyncExternalStore(
    props.manager.subscribe,
    props.manager.snapshot,
  );
  return session.status === "ready" ? (
    <ProfileSession key={session.userId} {...props} userId={session.userId} />
  ) : null;
}
function ProfileSession({
  manager,
  onCollector,
  onSettings,
  onProfileSaved,
  onEditDeviceProfile,
  userId,
}: Props & { userId: string }) {
  const session = manager.snapshot();
  const load = useCallback(async () => {
    const store = preparedTabsFor(session);
    const [value, photoUri] = await Promise.all([
      store.load("profile", () => manager.profile()),
      store.load("avatar", () => resolveAvatar(userId)),
    ]);
    return { value, photoUri };
  }, [manager, session, userId]);
  const { state, retry } = usePreparedTab(session, "profile-page", load);
  const [editing, setEditing] = useState<Profile | null>(null);
  const { fontScale: systemScale, width } = useWindowDimensions();
  const fontScale = systemScale * useAppScale();
  const columns =
    fontScale >= 2 || width < 300 ? 1 : fontScale > 1.45 || width < 345 ? 2 : 3;
  const stillHere = () => manager.snapshot() === session;
  // The draft and conflict/transport feedback belong to the editor, not to the display cache.
  if (editing) return (
    <NicknameEditor
          manager={manager}
          onEditDeviceProfile={() => {
            if (!stillHere()) return;
            setEditing(null);
            onEditDeviceProfile(userId);
          }}
          profile={editing}
          close={() => setEditing(null)}
          saved={(value) => {
            if (!stillHere()) return;
            onProfileSaved(value);
            setEditing(null);
          }}
        />
  );
  if (state.status === "loading") return <TabLoadingFallback />;
  if (state.status === "error") return <Screen><Text accessibilityRole="alert" style={s.error}>{errorMessage(state.cause)}</Text><LinkButton label="다시 조회" onPress={retry} /></Screen>;
  const profile = state.value;
  const menu = [
    { icon: bell, label: "알림 설정", press: onCollector },
    {
      icon: mail,
      label: "문의하기",
      press: () =>
        Alert.alert("문의하기", "앱 안에서는 아직 문의를 접수하지 않아요."),
    },
    {
      icon: helpIcon,
      label: "도움말",
      press: () =>
        Alert.alert(
          "도움말",
          "장부에서 거래를 찾거나 직접 기록할 수 있어요. 자동 기록 동의와 Android 알림 접근은 알림 설정에서 확인하거나 해제할 수 있어요.",
        ),
    },
    { icon: settings, label: "환경 설정", press: onSettings },
    {
      icon: desktop,
      label: "PC 가계부",
      press: () =>
        Alert.alert(
          "PC 가계부",
          "앱에서 PC 가계부로 연결하는 기능은 준비 중이에요.",
        ),
    },
    {
      icon: notice,
      label: "공지사항",
      press: () =>
        Alert.alert("공지사항", "앱 안의 공지사항 페이지는 준비 중이에요."),
    },
  ];
  const name = profile.value.nickname?.trim() || "나의 장부";
  const email = profile.value.verifiedEmail || "이메일 확인 불가";
  return (
    <Screen spacing={16} topPadding={28} bottomPadding={42}>
      <Text figmaMetrics accessibilityRole="header" style={[s.title, ps.title]}>
        내 정보
      </Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={name + ", " + email + ", 프로필 편집"}
          onPress={() => setEditing(profile.value)}
          style={({ pressed }) => [ps.account, pressed && ps.pressed]}
        >
          <Initial
            size={70}
            photoUri={profile.photoUri}
            name={name}
            hasCustomAvatar={!!profile.value.avatarObjectKey}
          />
          <View style={ps.copy}>
            <Text figmaMetrics style={ps.nickname}>{name}</Text>
            <Text figmaMetrics style={ps.email}>{email}</Text>
          </View>
          <Image
            accessible={false}
            source={next}
            style={{ width: 24, height: 24 }}
          />
        </Pressable>

      <View style={ps.grid}>
        {Array.from({ length: Math.ceil(menu.length / columns) }, (_, i) => (
          <View key={i} style={ps.row}>
            {menu.slice(i * columns, (i + 1) * columns).map((item) => (
              <Pressable
                key={item.label}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                onPress={item.press}
                style={({ pressed }) => [ps.item, pressed && ps.pressed]}
              >
                <Image accessible={false} source={item.icon} style={ps.icon} />
                <Text figmaMetrics style={ps.label}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
        ))}
      </View>

    </Screen>
  );
}
const shell = {
  backgroundColor: ink.paper,
  borderColor: ink.border,
  borderRadius: 18,
  borderWidth: 1,
};
const ps = StyleSheet.create({
  title: { fontSize: 30, lineHeight: 36 },
  account: {
    ...shell,
    paddingHorizontal: 16,
    paddingVertical: 24,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    minHeight: 120,
  },
  nickname: { color: ink.text, fontSize: 20, lineHeight: 24, includeFontPadding: false, fontWeight: "700" },
  email: { color: ink.muted, fontSize: 14, lineHeight: 21, includeFontPadding: false, fontWeight: "300" },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  grid: { ...shell, paddingHorizontal: 16, paddingVertical: 24, gap: 24 },
  row: { flexDirection: "row", gap: 8 },
  item: {
    flex: 1,
    minWidth: 0,
    minHeight: 61,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 4,
  },
  pressed: { opacity: 0.65 },
  icon: { width: 28, height: 28 },
  label: {
    fontSize: 16, lineHeight: 19, includeFontPadding: false,
    fontWeight: "500",
    color: ink.text,
    textAlign: "center",
  },
});

function NicknameEditor({
  manager,
  onEditDeviceProfile,
  profile,
  close,
  saved,
}: {
  manager: SessionManager;
  onEditDeviceProfile: () => void;
  profile: Profile;
  close: () => void;
  saved: (profile: Profile) => void;
}) {
  const [original, setOriginal] = useState(profile),
    [draft, setDraft] = useState(profile.nickname ?? "");
  const [residence, setResidence] = useState(() => initialResidence(profile.residenceCountry, profile.ledgerTimeZone));
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const alive = useRef(true),
    locked = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function save() {
    if (locked.current) return;
    const priorResidence = initialResidence(original.residenceCountry, original.ledgerTimeZone);
    const needsResidence = original.residenceRequired === true ||
      priorResidence.country !== residence.country || priorResidence.zone !== residence.zone;
    if (needsResidence && !validResidence(residence)) {
      setError("거주 국가와 필요한 지역을 선택해 주세요.");
      return;
    }
    const nicknameInput = profileNicknameUpdate(draft, original.version);
    if (!nicknameInput) {
      setError("별명은 50자 이내로 입력해 주세요.");
      return;
    }
    const nickname = nicknameInput.nickname ?? null;
    const nicknameChanged = nickname !== original.nickname;
    if (!nicknameChanged && !needsResidence) {
      close();
      return;
    }
    locked.current = true;
    setBusy(true);
    setError("");
    const ownerAtSave = manager.snapshot();
    try {
      const value = await manager.updateProfile({
        expectedVersion: original.version,
        ...(nicknameChanged ? { nickname } : {}),
        ...(needsResidence
          ? { residenceCountry: residence.country, ledgerTimeZone: residence.zone }
          : {}),
      });
      if (manager.snapshot() === ownerAtSave) saved(value);
    } catch (cause) {
      if (!alive.current) return;
      if (
        cause instanceof ClientError &&
        cause.code === "PROFILE_VERSION_CONFLICT"
      ) {
        try {
          const latest = await manager.profile();
          if (alive.current) {
            setOriginal(latest);
            setDraft(latest.nickname ?? "");
            setResidence(initialResidence(latest.residenceCountry, latest.ledgerTimeZone));
            setError(
              "다른 곳에서 변경한 별명을 불러왔어요. 확인 후 다시 저장해 주세요.",
            );
          }
        } catch (readError) {
          if (alive.current) setError(errorMessage(readError));
        }
      } else setError(errorMessage(cause));
    } finally {
      locked.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <Modal
      visible
      animationType="slide"
      onRequestClose={() => {
        if (!locked.current) close();
      }}
    >
      <SafeAreaView style={s.page}>
        <KeyboardAvoidingView style={s.page} behavior="height">
          <ScrollView
            contentContainerStyle={s.pad}
            keyboardShouldPersistTaps="handled"
          >
            <View style={s.row}>
              <Heading>프로필 편집</Heading>
              <LinkButton label="취소" onPress={close} disabled={busy} />
            </View>
            <Text style={s.body}>별명</Text>
            <TextInput
              accessibilityLabel="별명"
              style={common.input}
              value={draft}
              onChangeText={setDraft}
              maxLength={50}
              editable={!busy}
              autoCapitalize="none"
              placeholder="장부에서 사용할 이름"
              placeholderTextColor={ink.muted}
            />
            {original.residenceRequired !== true ? (
              <Text style={s.muted}>별명만 바꿀 때는 거주지를 그대로 두셔도 돼요.</Text>
            ) : null}
            <ResidenceFields value={residence} onChange={setResidence} disabled={busy}/>
            <LinkButton
              label="이 기기의 선택 프로필"
              disabled={busy}
              onPress={onEditDeviceProfile}
            />
            {!!error && (
              <Text accessibilityRole="alert" style={s.error}>
                {error}
              </Text>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              style={common.button}
              disabled={busy}
              onPress={() => void save()}
            >
              <Text style={common.buttonText}>
                {busy ? "저장 중…" : "저장"}
              </Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
