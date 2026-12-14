// @vitest-environment jsdom
import { createRequire } from "node:module";
import { act, createElement as h, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { EnvironmentSettingsScreen } from "./environment-settings-screen";
import { textPreferences } from "../platform/text-size-preference";
import { OnboardingScreen } from "./onboarding-screen";
import { ProfileTab } from "./dashboard-profile";
import { ClientError } from "../api/client-error";
import { preparedTabsFor } from "../ledger/prepared-tab-store";
import type { SessionManager } from "../auth/session-manager";
import type { Profile, UpdateProfileInput } from "@account-book/contracts";

const alert = vi.hoisted(() => vi.fn());
const photoFor = vi.hoisted(() => vi.fn());
const measurePhoto = vi.hoisted(() => vi.fn(async () => ({ width: 12, height: 12 })));
const localDecision = vi.hoisted(()=>vi.fn(async()=>true));
vi.mock("../profile/device-profile", () => ({ readDeviceProfile: photoFor,hasProfileDecision:localDecision }));
vi.mock("expo-secure-store",()=>({setItemAsync:async()=>{}}));
vi.mock("react-native", async () => {
  const { createElement: h } = await import("react");
  const box = ({ children }: { children?: ReactNode }) =>
    h("div", null, children);
  return {
    Text: box,
    ActivityIndicator: () => h("div", { role: "progressbar" }),
    View: box,
    ScrollView: box,
    Modal: ({visible,children}:{visible:boolean;children:ReactNode})=>visible?h("div",null,children):null,
    FlatList: ({data,renderItem}:{data:{id:string|null;name:string}[];renderItem:(p:{item:{id:string|null;name:string}})=>ReactNode})=>h("div",null,data.map(item=>h("div",{key:item.id??"none"},renderItem({item})))),
    KeyboardAvoidingView: box,
    TextInput: ({ value, onChangeText }: { value: string; onChangeText: (v:string)=>void }) =>
      h("input", { value, onChange:()=>{}, onInput:(e:{currentTarget:HTMLInputElement})=>onChangeText(e.currentTarget.value) }),
    Image: Object.assign(({
      source,
      onError,
      style,
    }: {
      source: { uri?: string };
      onError?: () => void;
      style?: { width?: number; height?: number };
    }) =>
      source?.uri ? h("img", { src: source.uri, onError, width: style?.width, height: style?.height, alt: "" }) : null, { getSize: measurePhoto }),
    StyleSheet: { create: (v: unknown) => v,flatten:(v:unknown)=>v },
    useWindowDimensions: () => ({ width: 390, fontScale: 1 }),
    Alert: { alert },
    Pressable: ({
      children,
      onPress,
      accessibilityLabel,
    }: {
      children: ReactNode;
      onPress: () => void;
      accessibilityLabel?: string;
    }) =>
      h(
        "button",
        { "aria-label": accessibilityLabel, onClick: onPress },
        children,
      ),
  };
});

it("never paints an old owner's delayed email over the signed-in profile", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let state = {status:"ready",userId:"test-a"};
  const listeners = new Set<()=>void>(); let finishA!:(value:unknown)=>void;
  const manager = { snapshot:()=>state,subscribe:(f:()=>void)=>{listeners.add(f);return ()=>listeners.delete(f);},
    profile:()=> state.userId==="test-a" ? new Promise(resolve=>{finishA=resolve;}) :
      Promise.resolve({nickname:"계정 B",verifiedEmail:null,avatarObjectKey:null}) };
  const host=document.createElement("div"),root=createRoot(host),noop=()=>{};
  try {
    await act(async()=>root.render(h(ProfileTab,{manager:manager as unknown as SessionManager,onCollector:noop,onSettings:noop,onProfileSaved:noop,onEditDeviceProfile:noop})));
    expect(host.querySelectorAll('[role="progressbar"]')).toHaveLength(1);
    expect(host.textContent).not.toContain("환경 설정");
    await act(async()=>{state={status:"ready",userId:"test-b"};listeners.forEach(f=>f());});
    await act(async()=>finishA({nickname:"계정 A",verifiedEmail:"old@example.test"}));
    expect(host.textContent).toContain("계정 B"); expect(host.textContent).toContain("이메일 확인 불가");
    expect(host.textContent).not.toContain("old@example.test");
  } finally {await act(async()=>root.unmount());vi.unstubAllGlobals();}
});
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: ReactNode }) =>
    h("div", null, children),
}));
const { createRoot } = createRequire(import.meta.url)("react-dom/client") as {
  createRoot(n: HTMLElement): { render(n: ReactNode): void; unmount(): void };
};

async function withProfileEditor(
  initial: Pick<Profile, "residenceCountry" | "ledgerTimeZone" | "residenceRequired">,
  test: (editor: {
    updateProfile: (input: UpdateProfileInput) => Promise<Profile>;
    click: (label: string) => Promise<void>;
    changeNickname: (value: string) => Promise<void>;
    host: HTMLElement;
  }) => Promise<void>,
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const userId = "11111111-1111-4111-8111-111111111111";
  const session = { status: "ready", userId };
  const profile: Profile = {
    id: userId,
    nickname: "별명",
    signupProvider: "email",
    verifiedEmail: "synthetic@example.test",
    avatarObjectKey: null,
    role: "member",
    version: 3,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...initial,
  };
  const manager = {
    snapshot: () => session,
    subscribe: () => () => {},
    profile: async () => profile,
    updateProfile: vi.fn(async ({ nickname, residenceCountry, ledgerTimeZone }: UpdateProfileInput): Promise<Profile> => ({
      ...profile,
      nickname: nickname === undefined ? profile.nickname : nickname,
      residenceCountry: residenceCountry ?? profile.residenceCountry,
      ledgerTimeZone: ledgerTimeZone ?? profile.ledgerTimeZone,
      version: 4,
    })),
  };
  const host = document.createElement("div");
  const root = createRoot(host);
  const click = async (label: string) => {
    const button = Array.from(host.querySelectorAll("button")).find(
      (item) => item.getAttribute("aria-label")?.includes(label) || item.textContent === label,
    );
    expect(button, label).toBeTruthy();
    await act(async () => button!.click());
  };
  try {
    await act(async () => root.render(h(ProfileTab, {
      manager: manager as unknown as SessionManager,
      onCollector: vi.fn(),
      onSettings: vi.fn(),
      onProfileSaved: vi.fn(),
      onEditDeviceProfile: vi.fn(),
    })));
    await click("프로필 편집");
    await test({
      updateProfile: manager.updateProfile,
      click,
      async changeNickname(value) {
        const input = host.querySelector("input")!;
        await act(async () => {
          input.value = value;
          input.dispatchEvent(new Event("input", { bubbles: true }));
        });
      },
      host,
    });
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
}

it.each([
  { draft: "  새 별명  ", nickname: "새 별명" },
  { draft: "  ", nickname: null },
])("saves a nickname change without choosing a legacy account's country ($nickname)", async ({ draft, nickname }) => {
  await withProfileEditor(
    { residenceCountry: null, ledgerTimeZone: "Asia/Seoul", residenceRequired: false },
    async ({ updateProfile, click, changeNickname }) => {
      await changeNickname(draft);
      await click("저장");
      expect(updateProfile).toHaveBeenCalledExactlyOnceWith({ nickname, expectedVersion: 3 });
    },
  );
});

it("omits an unchanged residence from a nickname edit", async () => {
  await withProfileEditor(
    { residenceCountry: "KR", ledgerTimeZone: "Asia/Seoul" },
    async ({ updateProfile, click, changeNickname }) => {
      await changeNickname("새 별명");
      await click("저장");
      expect(updateProfile).toHaveBeenCalledExactlyOnceWith({ nickname: "새 별명", expectedVersion: 3 });
    },
  );
});

it.each([
  { residenceCountry: null, ledgerTimeZone: "Asia/Seoul", residenceRequired: true },
  { residenceCountry: "KR", ledgerTimeZone: "Asia/Seoul", residenceRequired: false },
])("only saves a required or changed residence after a valid region is chosen ($residenceRequired)", async (initial) => {
  await withProfileEditor(initial, async ({ updateProfile, click, host }) => {
    if (initial.residenceRequired) {
      await click("저장");
      expect(updateProfile).not.toHaveBeenCalled();
    }
    await click("거주 국가");
    await click("미국");
    await click("저장");
    expect(host.querySelector('[role="alert"]')?.textContent ?? host.textContent).toContain("거주 국가와 필요한 지역을 선택해 주세요.");
    expect(updateProfile).not.toHaveBeenCalled();
    await click("거주 지역");
    await click("뉴욕 · America/New_York");
    await click("저장");
    expect(updateProfile).toHaveBeenCalledExactlyOnceWith({
      residenceCountry: "US",
      ledgerTimeZone: "America/New_York",
      expectedVersion: 3,
    });
  });
});
it("shows the spinner through local portrait verification, then reopens without a spinner or an extra read", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const session = { status:"ready", userId:"avatar-owner" };
  let fail!: (reason: unknown) => void;
  const localUri = "file:///synthetic/portrait.png";
  photoFor.mockResolvedValueOnce({ photoUri: localUri });
  measurePhoto.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  const manager = {snapshot:()=>session,subscribe:()=>()=>{},profile:vi.fn(async()=>({nickname:"테스트",verifiedEmail:null}))};
  const props = { manager:manager as unknown as SessionManager, onCollector:vi.fn(), onSettings:vi.fn(), onProfileSaved:vi.fn(), onEditDeviceProfile:vi.fn() };
  const host=document.createElement("div"), root=createRoot(host);
  try {
    await act(async()=>root.render(h(ProfileTab, props)));
    expect(host.querySelector('[role="progressbar"]')).not.toBeNull();
    expect(host.textContent).not.toContain("환경 설정");
    await act(async()=>fail(new Error("broken local file")));
    expect(host.textContent).toContain("환경 설정");
    expect(host.querySelector("img")).toBeNull();
    await act(async()=>root.render(null));
    act(()=>root.render(h(ProfileTab, props)));
    expect(host.querySelector('[role="progressbar"]')).toBeNull();
    expect(host.textContent).toContain("환경 설정");
    expect(manager.profile).toHaveBeenCalledTimes(1);
  } finally { await act(async()=>root.unmount()); vi.unstubAllGlobals(); }
});
it("keeps the profile draft and retry feedback when an uncertain save invalidates page data", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const session = {status:"ready",userId:"draft-owner"}, store=preparedTabsFor(session);
  const profile={nickname:"별명",verifiedEmail:null,residenceCountry:"KR",ledgerTimeZone:"Asia/Seoul",version:1};
  const manager={snapshot:()=>session,subscribe:()=>()=>{},profile:vi.fn(async()=>profile),
    updateProfile:vi.fn(async()=>{store.invalidate(); throw new ClientError("NETWORK");})};
  const host=document.createElement("div"),root=createRoot(host);
  try {
    await act(async()=>root.render(h(ProfileTab, {manager:manager as unknown as SessionManager,onCollector:vi.fn(),onSettings:vi.fn(),onProfileSaved:vi.fn(),onEditDeviceProfile:vi.fn()})));
    await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label*="프로필 편집"]')!.click());
    const input=host.querySelector("input")!;
    await act(async()=>{input.value="새별명"; input.dispatchEvent(new Event("input",{bubbles:true}));});
    await act(async()=>Array.from(host.querySelectorAll("button")).find(b=>b.textContent==="저장")!.click());
    expect(manager.updateProfile).toHaveBeenCalledOnce();
    expect(host.querySelector("input")?.value).toBe("새별명");
    expect(host.textContent).toContain("네트워크를 확인한 뒤 다시 시도");
  } finally { await act(async()=>root.unmount()); vi.unstubAllGlobals(); }
});
it("keeps consent management and account settings reachable without inventing deferred pages", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  photoFor.mockResolvedValue({ photoUri: "file:///private/synthetic.jpg" });
  const state = { status: "ready", userId: "test-owner" };
  const manager = {
    snapshot: () => state,
    subscribe: () => () => {},
    profile: async () => ({
      nickname: "테스트",
      verifiedEmail: "member@example.test",
      signupProvider: "email",
      avatarObjectKey: null,
    }),
    collectorState: async () => ({ state: "inactive" }),
    notificationConsent: async () => ({ state: "not_granted" }),
  };
  const editDevice = vi.fn(),
    collector = vi.fn(),
    residence = vi.fn(),
    host = document.createElement("div"),
    root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        h(ProfileTab, {
          manager: manager as unknown as SessionManager,
          onCollector: collector,
          onSettings: residence,
          onProfileSaved: vi.fn(),
          onEditDeviceProfile: editDevice,
        }),
      ),
    );
    function button(label: string) {
      const btn = Array.from(host.querySelectorAll("button")).find(
        (b) =>
          b.getAttribute("aria-label") === label || b.textContent === label,
      );
      expect(btn, label).toBeTruthy();
      return btn!;
    }
    for (const label of [
      "알림 설정",
      "문의하기",
      "도움말",
      "환경 설정",
      "PC 가계부",
      "공지사항",
    ])
      button(label);
    expect(photoFor).toHaveBeenCalledWith("test-owner");
    expect(host.querySelector("img")?.getAttribute("width")).toBe("70");
    expect(host.querySelector("img")?.getAttribute("height")).toBe("70");
    expect(host.querySelector("img")?.getAttribute("src")).toBe(
      "file:///private/synthetic.jpg",
    );
    await act(async () =>
      host.querySelector("img")!.dispatchEvent(new Event("error")),
    );
    expect(host.querySelector("img")).toBeNull();
    await act(async () => button("테스트, member@example.test, 프로필 편집").click());
    await act(async () => button("이 기기의 선택 프로필").click());
    expect(editDevice).toHaveBeenCalledWith("test-owner");
    await act(async () => button("알림 설정").click());
    expect(collector).toHaveBeenCalledOnce();
    await act(async () => button("환경 설정").click());
    expect(alert).not.toHaveBeenCalledWith("환경 설정", expect.anything(), expect.anything());
    expect(residence).toHaveBeenCalledOnce();
    expect(host.textContent).toContain("member@example.test");
    expect(host.textContent).not.toContain("@gmail");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("previews without applying, saves explicitly and returns from the settings page",async()=>{
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const host=document.createElement("div"),root=createRoot(host),back=vi.fn();
  const button=(t:string)=>Array.from(host.querySelectorAll("button")).find(b=>b.textContent===t)!;
  try {
    await act(async()=>root.render(h(EnvironmentSettingsScreen,{manager:{snapshot:()=>({status:"ready"})} as unknown as SessionManager,onBack:back})));
    expect(host.textContent).toContain("이번 달 지출 123,450원");
    await act(async()=>button("더 크게").click());expect(textPreferences.snapshot()).toBe("system");
    await act(async()=>button("적용").click());expect(textPreferences.snapshot()).toBe("extraLarge");
    await act(async()=>button("내 정보로 돌아가기").click());expect(back).toHaveBeenCalledOnce();
  }finally{await act(async()=>root.unmount());await textPreferences.apply("system");vi.unstubAllGlobals();}
});

it("requires country only for the rollout cohort; clearing a multi-zone choice never reuses the prior region",async()=>{
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const host=document.createElement("div"),root=createRoot(host),done=vi.fn();
  const updateProfile=vi.fn(async()=>({}));const snapshot=()=>({status:"ready",userId:"a"});
  const mount=(required:boolean)=>act(async()=>root.render(h(OnboardingScreen,{
    key:String(required),manager:{snapshot,profile:async()=>({residenceRequired:required,nativeSignupProfileEligible:true,version:3}),updateProfile} as unknown as SessionManager,userId:"a",onDone:done})));
  const btn=(label:string)=>Array.from(host.querySelectorAll("button")).find(b=>b.getAttribute("aria-label")?.startsWith(label)||b.textContent===label)!;
  try{
    localDecision.mockRejectedValueOnce(new Error("device unavailable")).mockRejectedValueOnce(new Error("device unavailable"));
    await mount(false);expect(done).toHaveBeenCalledOnce();done.mockClear();
    await mount(true);expect(done).not.toHaveBeenCalled();await act(async()=>btn("거주 국가").click());await act(async()=>btn("대한민국").click());
    expect(host.textContent).toContain("Asia/Seoul");
    await act(async()=>btn("거주 국가").click());await act(async()=>btn("미국").click());
    expect(host.textContent).not.toContain("Asia/Seoul");await act(async()=>btn("확인하고 계속").click());expect(updateProfile).not.toHaveBeenCalled();
    await act(async()=>btn("거주 지역").click());await act(async()=>btn("뉴욕 · America/New_York").click());
    await act(async()=>btn("확인하고 계속").click());expect(updateProfile).toHaveBeenCalledWith({residenceCountry:"US",ledgerTimeZone:"America/New_York",expectedVersion:3});expect(done).toHaveBeenCalledOnce();
  } finally {await act(async()=>root.unmount());vi.unstubAllGlobals();}
});

