import { TabLoadingFallback } from "./tab-loading-fallback";
import { useEffect, useState, useSyncExternalStore } from "react";
import { BackHandler, KeyboardAvoidingView, View } from "react-native";
import { Text } from "./app-typography";
import type { SessionManager } from "../auth/session-manager";
import type { ManualWorkspace } from "../ledger/manual-workspace";
import type { ReferenceWorkspace } from "../ledger/reference-workspace";
import type { CollectorEnrollment } from "../collector/collector-enrollment";
import { LedgerScreen } from "./ledger-screen";
import { ManualEntryScreen } from "./manual-entry-screen";
import { ResidenceScreen } from "./residence-screen";
import { CollectorScreen } from "./collector-screen";
import { common } from "./theme";
import { DashboardNavigation } from "./dashboard-navigation";
import { AnalysisTab } from "./dashboard-analysis";
import { HomeTab } from "./dashboard-home";
import { BenefitsRotationScope } from "./benefits-rotation";
import { EnvironmentSettingsScreen } from "./environment-settings-screen";
import { ProfileTab } from "./dashboard-profile";
import { Action } from "./form-controls";

/** 인증된 화면의 경로만 담당한다. 초안/저장 시도의 수명은 상위 workspace에 있다. */
export function LedgerFlow({
  manager,
  workspace,
  enrollment,
  references,
  onEditDeviceProfile,
}: {
  manager: SessionManager;
  workspace: ManualWorkspace;
  enrollment: CollectorEnrollment;
  references: ReferenceWorkspace;
  onEditDeviceProfile: (userId: string) => void;
}) {
  const state = useSyncExternalStore(workspace.subscribe, workspace.snapshot);
  const [ledgerVisited, setLedgerVisited] = useState(state.tab === "ledger");
  function selectTab(tab: typeof state.tab) {
    if (tab === "ledger") setLedgerVisited(true);
    workspace.selectTab(tab);
  }
  useEffect(() => {
    void workspace.load();
  }, [workspace]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (state.screen === "ledger") {
          if (state.tab === "home") return false;
          workspace.selectTab("home");
          return true;
        }
        if (state.screen === "collector") enrollment.cancel();
        if (state.screen === "residence") workspace.returnFromResidence();
        else workspace.open("ledger");
        return true;
      },
    );
    return () => subscription.remove();
  }, [state.screen, state.tab, workspace, enrollment]);
  if (state.screen === "settings") return <EnvironmentSettingsScreen manager={manager} onBack={() => workspace.open("ledger")}/>;
  if (state.screen === "manual")
    return (
      <KeyboardAvoidingView style={common.page} behavior="height">
        <ManualEntryScreen workspace={workspace} />
      </KeyboardAvoidingView>
    );
  if (state.screen === "residence")
    return (
      <KeyboardAvoidingView style={common.page} behavior="height">
        <ResidenceScreen workspace={workspace} />
      </KeyboardAvoidingView>
    );
  if (state.screen === "collector")
    return (
      <CollectorScreen
        enrollment={enrollment}
        manager={manager}
        zone={
          state.loading || state.error
            ? null
            : (state.profile?.ledgerTimeZone ?? null)
        }
        onResidence={() => {
          enrollment.stop();
          workspace.open("residence");
          void workspace.load();
        }}
        onBack={() => {
          enrollment.cancel();
          workspace.open("ledger");
        }}
      />
    );
  const status = state.entry?.snapshot().status;
  const zone =
    state.error || !state.context ? null : state.context.ledgerTimeZone;
  const contextPending = !state.context && !state.error;
  return (
    <View style={common.page}>
      {(ledgerVisited || state.tab === "ledger") && (
        <View
          style={{ flex: 1, display: state.tab === "ledger" ? "flex" : "none" }}
          importantForAccessibility={state.tab === "ledger" ? "auto" : "no-hide-descendants"}
          accessibilityElementsHidden={state.tab !== "ledger"}
        >
          {contextPending ? <TabLoadingFallback /> : state.error ? <View style={common.container}><Text accessibilityRole="alert" style={common.error}>장부 설정을 불러오지 못했어요.</Text><Action label="다시 불러오기" action={() => void workspace.load()} /></View> : <LedgerScreen
            isActive={state.tab === "ledger"}
            {...(zone ? { zone } : {})}
            key={
              state.listVersion +
              ":" +
              (state.profile?.ledgerTimeZone ?? "unconfigured")
            }
            manager={manager}
            references={references}
            onReferencesChanged={() => {
              void workspace.load();
            }}
            onCreate={() => workspace.open("manual")}
            onCollector={() => workspace.open("collector")}
            onLoadStarted={() => workspace.beginListCheck()}
            onLoaded={(receipt) => workspace.markListChecked(receipt)}
            notice={
              status === "uncertain" ||
              status === "saving" ||
              status === "saved" ? (
                <Text
                  style={
                    status === "uncertain" ? common.error : common.secondary
                  }
                >
                  {status === "uncertain"
                    ? "저장 결과 확인이 필요한 기록이 있어요. 목록 확인 후 ‘입력 이어가기’에서 처리해 주세요."
                    : status === "saving"
                      ? "저장 확인 중이에요. 입력 화면에서 상태를 확인할 수 있어요."
                      : "거래를 저장했어요. 아래 목록은 서버에서 다시 불러와요."}
                </Text>
              ) : null
            }
            createLabel={
              state.draft?.amount && status !== "saved"
                ? "입력 이어가기"
                : "거래 직접 기록"
            }
          />}
        </View>
      )}
      {state.tab === "profile" && (
        <ProfileTab
          manager={manager}
          onEditDeviceProfile={onEditDeviceProfile}
          onCollector={() => workspace.open("collector")}
          onSettings={() => workspace.open("settings")}
          onProfileSaved={value=>void workspace.acceptProfileSave(value)}
        />
      )}
      <BenefitsRotationScope>
        {(state.tab === "analysis" || state.tab === "home") &&
          (contextPending ? <TabLoadingFallback /> : zone ? (
            state.tab === "analysis" ? (
              <AnalysisTab manager={manager} zone={zone} />
            ) : (
              <HomeTab
                manager={manager}
                zone={zone}
                onLedger={() => selectTab("ledger")}
              />
            )
          ) : (
            <View
              style={[
                common.container,
                { flex: 1, paddingVertical: 28, gap: 12 },
              ]}
            >
              <Text accessibilityRole="header" style={common.title}>
                {state.tab === "home" ? "홈" : "소비 분석"}
              </Text>
              <Text style={common.body}>
                {state.error
                    ? "장부 설정을 불러오지 못했어요."
                    : "월별 내역을 보려면 장부의 기준 시간대를 설정해 주세요."}
              </Text>
              {state.error ? (
                <Action
                  label="다시 불러오기"
                  action={() => void workspace.load()}
                />
              ) : !state.loading && state.profile ? (
                <Action
                  label="기준 시간대 설정"
                  action={() => workspace.open("residence")}
                />
              ) : null}
            </View>
          ))}
      </BenefitsRotationScope>
      <DashboardNavigation active={state.tab} onSelect={selectTab} />
    </View>
  );
}
