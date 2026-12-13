import { useRef, useState, useSyncExternalStore } from "react";
import { Text } from "react-native";
import { residenceCountries, zonesForCountry } from "@account-book/contracts";
import type { ManualWorkspace } from "../ledger/manual-workspace";
import { Action, ChoiceField, Field, FormPage } from "./form-controls";
import { manualError } from "./manual-error";
import { common } from "./theme";

const countryOptions = [
  { id: null, name: "국가 선택" },
  ...residenceCountries.map(({ code, name }) => ({ id: code, name })),
];
type Residence = { country: string | null; zone: string | null };
type SaveTarget = "nickname" | "residence";

/** 닉네임과 장부 거주 기준을 각각 명시적으로 저장한다. */
export function ResidenceScreen({ workspace }: { workspace: ManualWorkspace }) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot);
  const [residence, setResidence] = useState<Residence | null>(null);
  const [nicknameDraft, setNickname] = useState<string | null>(null);
  const [saving, setSaving] = useState<SaveTarget | null>(null);
  const inFlight = useRef(false);
  const [error, setError] = useState<{ target: SaveTarget; message: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const disabled = saving !== null || state.loading || !state.profile;
  const nickname = nicknameDraft ?? state.profile?.nickname ?? "";
  const savedCountry = state.profile?.residenceCountry ?? null;
  const country = residence ? residence.country : savedCountry;
  const zones = zonesForCountry(country ?? "");
  const storedZone = state.profile?.ledgerTimeZone ?? "";
  const zone = residence
    ? residence.zone
    : zones.includes(storedZone)
      ? storedZone
      : null;
  const residenceReady = !!(country && zone && zones.includes(zone));

  function selectCountry(next: string | null) {
    const nextZones = zonesForCountry(next ?? "");
    setResidence({
      country: next,
      zone: nextZones.length === 1 ? nextZones[0] ?? null : null,
    });
  }

  async function save(target: SaveTarget, change: () => Promise<void>) {
    if (disabled || inFlight.current) return;
    inFlight.current = true;
    setSaving(target);
    setError(null);
    setNotice(null);
    try {
      await change();
      if (target === "nickname") {
        setNickname(null);
        setNotice("닉네임을 저장했어요.");
      }
    } catch (cause) {
      setError({ target, message: manualError(cause) });
    } finally {
      inFlight.current = false;
      setSaving(null);
    }
  }
  return (
    <FormPage>
      <Action
        label="입력으로 돌아가기"
        secondary
        action={() => workspace.open("manual")}
      />
      <Text accessibilityRole="header" style={common.title}>
        닉네임
      </Text>
      <Field
        label="닉네임 입력"
        hint="비운 채로 저장하면 현재 닉네임을 해제해요."
        value={nickname}
        onChangeText={setNickname}
        editable={!disabled}
        maxLength={50}
      />
      <Action
        label={saving === "nickname" ? "닉네임 저장 중…" : "닉네임 저장"}
        secondary
        disabled={
          disabled || (nickname.trim() || null) === (state.profile?.nickname ?? null)
        }
        action={() =>
          void save("nickname", () => workspace.setNickname(nickname))
        }
      />
      {error?.target === "nickname" ? (
        <Text accessibilityRole="alert" style={common.error}>
          {error.message}
        </Text>
      ) : null}
      {notice ? (
        <Text accessibilityLiveRegion="polite" style={common.secondary}>
          {notice}
        </Text>
      ) : null}
      <Text accessibilityRole="header" style={common.title}>
        장부 거주 기준
      </Text>
      <Text style={common.body}>평소 거주하는 국가와 시간대를 선택해 주세요.</Text>
      {state.profile?.residenceRequired ? (
        <Text style={common.secondary}>
          새 계정은 거주 국가를 설정해야 해요. 시간대가 여러 개인 국가라면
          지역도 선택해 주세요.
        </Text>
      ) : null}
      <Text style={common.secondary}>
        여행 때문에 바꿀 필요는 없어요. 거래 입력의 ‘시각의 시간대’에 현지
        지역을 지정하면 돼요. 거주 기준을 변경해도 과거 기록의 날짜는 다시
        계산하지 않아요.
      </Text>
      <Text style={common.secondary}>
        현재: {state.profile?.ledgerTimeZone ?? "아직 설정하지 않았어요"}
      </Text>
      <ChoiceField
        label="거주 국가"
        value={country}
        options={countryOptions}
        disabled={disabled}
        onChange={selectCountry}
      />
      {zones.length > 1 ? (
        <ChoiceField
          label="거주 지역 시간대"
          value={zone}
          options={[
            { id: null, name: "지역 선택" },
            ...zones.map((id) => ({ id, name: id })),
          ]}
          disabled={disabled}
          onChange={(next) => setResidence({ country, zone: next })}
        />
      ) : zones.length === 1 ? (
        <Text style={common.secondary}>선택한 시간대: {zones[0]}</Text>
      ) : null}
      <Action
        label={
          saving === "residence" ? "설정 확인 중…" : "이 거주 기준으로 저장"
        }
        disabled={disabled || !residenceReady}
        action={() => {
          if (country && zone && residenceReady)
            void save("residence", () => workspace.setResidence(zone, country));
        }}
      />
      {error?.target === "residence" ? (
        <Text accessibilityRole="alert" style={common.error}>
          {error.message}
        </Text>
      ) : null}
    </FormPage>
  );
}
