import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Modal, View, Switch } from "react-native";
import { Text } from "./app-typography";
import { SafeAreaView } from "react-native-safe-area-context";
import { randomUUID } from "expo-crypto";
import {
  notificationMappingRestriction,
  type Account,
  type SourceMapping,
  type SourceMappingSave,
} from "@account-book/contracts";
import type { VersionedSettings } from "../ledger/versioned-settings";
import type { SessionManager } from "../auth/session-manager";
import { Action, ChoiceField, Field, FormPage } from "./form-controls";
import { common } from "./theme";
/** 연결은 알림 접근 허용과 별도다. 전체 계좌번호는 받지 않으며 기본적으로 사용 안 함이다. */
export function SourceMappingsScreen({
  model,
  manager,
  onClose,
}: {
  model: VersionedSettings<SourceMapping, SourceMappingSave>;
  manager: SessionManager;
  onClose(): void;
}) {
  const state = useSyncExternalStore(model.subscribe, model.snapshot),
    [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    void model.load();
    void manager
      .accounts(true)
      .then((r) => {
        if (alive) setAccounts(r.items);
      })
      .catch(() => {
        if (alive)
          setError("계좌 목록을 불러오지 못했어요. 화면을 다시 열어 주세요.");
      });
    return () => {
      alive = false;
    };
  }, [model, manager]);
  const d = state.draft,
    locked = state.saving || state.blocked;
  const original = d && state.items.find((row) => row.id === d.id);
  const retired = !!original && !!notificationMappingRestriction(original.sourceApp, original.parserVersion);
  const restrictedDraft = !!d && !!notificationMappingRestriction(d.sourceApp, d.parserVersion);
  const canSave = !locked && !error && (retired ? !!original?.enabled && !d?.enabled : !restrictedDraft);
  function close() {
    if (state.saving) return;
    if (d) {
      Alert.alert(
        "목록으로 돌아갈까요?",
        "저장하지 않은 입력은 사라져요. 저장 결과가 불명확했다면 목록을 먼저 확인해 주세요.",
        [
          { text: "계속 편집", style: "cancel" },
          { text: "돌아가기", onPress: () => model.cancel() },
        ],
      );
    } else onClose();
  }
  return (
    <Modal visible onRequestClose={close}>
      <SafeAreaView style={common.page}>
        <FormPage>
          <Action
            secondary
            label={d ? "목록으로" : "장부로 돌아가기"}
            disabled={state.saving}
            action={close}
          />
          <Text style={common.title}>알림과 계좌 연결</Text>
          <Text style={common.secondary}>
            실제 은행 연결이 아니에요. 선택한 출처·형식·끝자리가 맞을 때 앞으로
            들어오는 거래의 장부 계좌를 지정해요. 여러 계좌가 맞으면 미지정으로
            남겨요. 카카오톡·문자 알림은 연결하지 않아요.
          </Text>
          {error || state.error ? (
            <Text style={common.error} accessibilityRole="alert">
              {error || state.error}
            </Text>
          ) : null}
          {d ? (
            <>
              {retired && <Text style={common.secondary}>지원이 종료된 알림 연결이에요. 사용을 끌 수 있지만 다시 켤 수 없어요.</Text>}
              <Field
                label="알림을 보낸 앱 패키지"
                value={d.sourceApp}
                editable={!locked && !retired}
                autoCapitalize="none"
                onChangeText={(sourceApp) => model.edit({
                  sourceApp,
                  ...(sourceApp !== "com.android.shell" && d.parserVersion === "financial-message-v1" ? { parserVersion: "kb-v1" } : {}),
                })}
                hint="예: com.kbstar.kbbank · 합성 시험: com.android.shell"
              />
              <ChoiceField
                label="알림 판독 형식"
                value={d.parserVersion}
                disabled={locked || retired}
                options={[
                  { id: "kb-v1", name: "KB 입출금" },
                  { id: "kakao-v1", name: "카카오뱅크 입출금" },
                  { id: "toss-v1", name: "토스 입출금" },
                  ...(d.sourceApp === "com.android.shell"
                    ? [{ id: "financial-message-v1", name: "합성 검수 전용 형식" }]
                    : retired && d.parserVersion === "financial-message-v1"
                      ? [{ id: "financial-message-v1", name: "기존 알림 형식" }]
                      : []),
                ]}
                onChange={(v) => {
                  if (v)
                    model.edit({
                      parserVersion: v as SourceMappingSave["parserVersion"],
                    });
                }}
              />
              <Field
                label="알림에 표시된 계좌 끝 3~4자리 (선택)"
                value={d.accountSuffix ?? ""}
                editable={!locked && !retired}
                keyboardType="number-pad"
                maxLength={4}
                onChangeText={(value) =>
                  model.edit({ accountSuffix: value || null })
                }
                hint="비워두면 계좌 단서가 없는 알림에만 적용해요. 같은 앱에서 여러 계좌를 사용한다면 주의해 주세요."
              />
              <ChoiceField
                label="가계부 계좌"
                value={d.accountId || null}
                disabled={locked || retired}
                options={[
                  { id: null, name: "선택해 주세요" },
                  ...accounts
                    .filter((a) => a.archivedAt === null || (retired && a.id === d.accountId))
                    .map((a) => ({ id: a.id, name: a.name })),
                ]}
                onChange={(id) => model.edit({ accountId: id ?? "" })}
              />
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
              >
                <Text style={common.body}>이 연결 사용</Text>
                <Switch
                  accessibilityLabel="이 연결 사용"
                  disabled={locked || (retired && !d.enabled)}
                  value={d.enabled}
                  onValueChange={(enabled) => model.edit({ enabled })}
                />
              </View>
              <Action
                label={state.saving ? "저장 중…" : "연결 저장"}
                disabled={!canSave}
                action={() => {
                  void model.save();
                }}
              />
            </>
          ) : (
            <>
              <Action
                label="새 연결 만들기"
                disabled={!state.loaded || !!error}
                action={() =>
                  model.begin({
                    id: randomUUID(),
                    expectedVersion: 0,
                    sourceApp: "",
                    parserVersion: "kb-v1",
                    accountSuffix: null,
                    accountId: "",
                    enabled: false,
                  })
                }
              />
              <Action
                secondary
                label="목록 새로고침"
                disabled={state.loading}
                action={() => {
                  void model.load();
                }}
              />
              {state.items.map((row) => (
                <View key={row.id} style={{ gap: 8, paddingVertical: 12 }}>
                  <Text style={common.body}>
                    {row.sourceApp} · {row.accountSuffix ?? "계좌 단서 없음"}
                  </Text>
                  <Text style={common.secondary}>
                    {accounts.find((a) => a.id === row.accountId)?.name ??
                      "계좌 확인 필요"}{" "}
                    · {row.enabled ? "사용" : "사용 안 함"}
                  </Text>
                  <Action
                    label="연결 수정"
                    secondary
                    action={() =>
                      model.begin({
                        id: row.id,
                        expectedVersion: row.version,
                        sourceApp: row.sourceApp,
                        parserVersion: row.parserVersion,
                        accountSuffix: row.accountSuffix,
                        accountId: row.accountId,
                        enabled: row.enabled,
                      })
                    }
                  />
                </View>
              ))}
              {!state.items.length && state.loaded ? (
                <Text style={common.secondary}>
                  저장한 연결이 없어요. 계좌를 연결하지 않아도 입출금은 계좌
                  미지정으로 기록할 수 있어요.
                </Text>
              ) : null}
            </>
          )}
        </FormPage>
      </SafeAreaView>
    </Modal>
  );
}
