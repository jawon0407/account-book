import { useEffect, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./app-typography";
import { authFont } from "./auth-font";
import {
  interests,
  localDay,
  normalizeBirthday,
  type Interest,
} from "../profile/optional-profile";
import {
  dismissOptionalProfile,
  pickProfilePhoto,
  readDeviceProfile,
  saveDeviceProfile,
  type SelectedPhoto,
} from "../profile/device-profile";
import {
  AuthButton,
  AuthField,
  AuthHeading,
  AuthMessage,
  AuthPage,
} from "./auth-form";

/** Only a signed-in owner may save; the system picker grants access to one image. */
export function OptionalProfileEditor({
  userId,
  editing = false,
  isOwnerReady,
  onDone,
}: {
  userId: string;
  editing?: boolean;
  isOwnerReady(): boolean;
  onDone(): void;
}) {
  const [birthday, setBirthday] = useState(""),
    [selected, setSelected] = useState<Interest[]>([]);
  const [previous, setPrevious] = useState<string | null>(null),
    [photo, setPhoto] = useState<SelectedPhoto | null | undefined>();
  const [candidate, setCandidate] = useState<SelectedPhoto | null>(null);
  const [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState(false);
  const alive = useRef(true),
    lock = useRef(false);
  const [revision, reload] = useState(0);
  useEffect(() => {
    let live = true;
    alive.current = true;
    setBusy(true);
    setError("");
    void readDeviceProfile(userId)
      .then((value) => {
        if (!live) return;
        setBirthday(value?.birthday ?? "");
        setSelected(value?.interests ?? []);
        setPrevious(value?.photoUri ?? null);
        setLoaded(true);
      })
      .catch(() => {
        if (live) setError("이 기기의 프로필을 불러오지 못했어요.");
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
      alive.current = false;
    };
  }, [userId, revision]);
  async function choose() {
    if (!isOwnerReady() || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const picked = await pickProfilePhoto();
      if (picked && alive.current) setCandidate(picked);
    } catch {
      if (alive.current)
        setError(
          "사진을 열지 못했어요. 8MB 이하의 JPG, PNG 또는 WebP 사진을 선택해 주세요.",
        );
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  async function finish(skip: boolean) {
    if (!isOwnerReady() || lock.current || (!skip && candidate)) return;
    if (skip) {
      if (!editing) void dismissOptionalProfile(userId).catch(() => {});
      onDone();
      return;
    }
    let date: string | null;
    try {
      date = normalizeBirthday(birthday, localDay(new Date()));
    } catch {
      setError("생년월일을 확인해 주세요. 예: 2000. 02. 29.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await saveDeviceProfile(userId, date, selected, photo, isOwnerReady);
      if (alive.current && isOwnerReady()) onDone();
    } catch {
      if (alive.current)
        setError("프로필을 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  const preview =
    candidate?.file.uri ?? (photo === undefined ? previous : photo?.file.uri);
  return (
    <AuthPage layout="entry">
      <View style={s.page}>
        <AuthHeading
          title="맞춤 혜택 프로필"
          caption="선택 항목은 나중에 입력해도 돼요."
        />
        <View style={s.fields}>
          <View style={s.field}>
            <Text figmaMetrics style={s.photoLabel}>프로필 사진 (선택)</Text>
            <View style={s.row}>
              <View style={s.avatar}>
                {preview ? (
                  <Image
                    accessibilityLabel="내 프로필 사진"
                    source={{ uri: preview }}
                    style={s.image}
                  />
                ) : (
                  <Text figmaMetrics style={s.avatarText}>기본</Text>
                )}
              </View>
              <View style={s.photoActions}>
                <SmallButton
                  label={
                    candidate
                      ? "이 사진 사용"
                      : preview
                        ? "사진 변경"
                        : "사진 등록"
                  }
                  disabled={busy || !loaded}
                  onPress={() => {
                    if (candidate) {
                      setPhoto(candidate);
                      setCandidate(null);
                    } else void choose();
                  }}
                />
                {preview ? (
                  <SmallButton
                    label={candidate ? "취소" : "삭제"}
                    secondary
                    disabled={busy || !loaded}
                    onPress={() => {
                      if (candidate) setCandidate(null);
                      else setPhoto(null);
                    }}
                  />
                ) : null}
              </View>
            </View>
            {candidate ? (
              <Text style={s.notice}>선택한 사진을 미리 봅니다.</Text>
            ) : null}
          </View>
          <AuthField
            label="생년월일 (선택)"
            placeholder="YYYY. MM. DD."
            value={birthday}
            keyboardType="numbers-and-punctuation"
            editable={!busy && loaded}
            maxLength={14}
            onChangeText={setBirthday}
          />
          <View style={s.field}>
            <Text figmaMetrics style={[s.label,authFont("Noto Sans")]}>취미·관심사 (선택)</Text>
            <View style={s.chips}>
              {interests.map((item) => {
                const checked = selected.includes(item);
                return (
                  <Pressable
                    key={item}
                    accessibilityRole="checkbox"
                    accessibilityLabel={item}
                    accessibilityState={{ checked, disabled: busy || !loaded }}
                    disabled={busy || !loaded}
                    onPress={() => {
                      if (!checked && selected.length >= 3) {
                        setError("관심사는 최대 3개까지 선택할 수 있어요.");
                        return;
                      }
                      setError("");
                      setSelected((items) =>
                        items.includes(item)
                          ? items.filter((x) => x !== item)
                          : [...items, item],
                      );
                    }}
                    style={s.chipTouch}
                  >
                    <View style={[s.chip, checked && s.checked]}>
                      <Text figmaMetrics style={[s.chipText, authFont("Inter"), checked && s.checkText]}>
                        {checked ? "✓ " : ""}
                        {item}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
        <Text figmaMetrics style={s.note}>
          선택한 정보는 이 기기에만 저장해요. 내 정보에서 변경하거나 지울 수
          있어요.
        </Text>
        {!!error && <AuthMessage tone="formError">{error}</AuthMessage>}
        {!loaded && !busy ? (
          <AuthButton
            label="다시 불러오기"
            onPress={() => reload((x) => x + 1)}
          />
        ) : (
          <AuthButton
            label="저장하고 계속"
            disabled={busy || !loaded || !!candidate}
            onPress={() => void finish(false)}
          />
        )}
        <AuthButton
          variant="link"
          label={editing ? "취소" : "건너뛰기"}
          disabled={busy}
          onPress={() => {
            if (!loaded) onDone();
            else void finish(true);
          }}
        />
      </View>
    </AuthPage>
  );
}
function SmallButton({
  label,
  disabled,
  secondary = false,
  onPress,
}: {
  label: string;
  disabled: boolean;
  secondary?: boolean;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={s.photoTouch}
    >
      <Text figmaMetrics style={[s.photoButton, secondary && s.secondaryPhoto]}>
        {label}
      </Text>
    </Pressable>
  );
}
const s = StyleSheet.create({
  secondaryPhoto: {
    backgroundColor: "#FFF",
    borderWidth: 1,
    borderColor: "#DBE1EB",
    color: "#526078",
  },
  notice: { fontSize: 12, lineHeight: 18, color: "#526078" },
  page: { gap: 40 },
  fields: { gap: 24 },
  field: { gap: 8 },
  label: { fontSize: 16, lineHeight: 22, includeFontPadding: false, fontWeight: "500", color: "#111111" },
  photoLabel: {
    fontSize: 15,
    lineHeight: 18,
    includeFontPadding: false,
    fontWeight: "700",
    color: "#162035",
  },
  row: {
    flexDirection: "row",
    gap: 16,
    alignItems: "center",
    flexWrap: "wrap",
  },
  photoActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  avatar: {
    minWidth: 60,
    minHeight: 60,
    borderRadius: 30,
    borderColor: "#DBE1EB",
    borderWidth: 1,
    backgroundColor: "#F3F5FA",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  image: { width: 58, height: 58 },
  avatarText: { fontSize: 14, lineHeight: 17, includeFontPadding: false, color: "#526078", fontWeight: "700" },
  photoTouch: { minHeight: 48, minWidth: 48, justifyContent: "center" },
  photoButton: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: "#ECF0FF",
    backgroundColor: "#ECF0FF",
    color: "#2844DA",
    fontWeight: "700",
    borderRadius: 6,
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: 8,
    maxWidth: 256,
  },
  chipTouch: {
    width: 80,
    maxWidth: "100%",
    minHeight: 48,
    justifyContent: "center",
  },
  chip: {
    minHeight: 34,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: "#DBE1EB",
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  checked: { backgroundColor: "#ECF0FF", borderColor: "#2844DA" },
  chipText: {
    fontSize: 14,
    lineHeight: 17,
    includeFontPadding: false,
    color: "#162035",
    textAlign: "center",
  },
  checkText: { color: "#2844DA" },
  note: { textAlign: "center", fontSize: 14, lineHeight: 17, includeFontPadding: false, color: "#526078" },
});
