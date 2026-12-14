import { expect, it, vi } from "vitest";
import { DEVICE_KEY, SESSION_KEY } from "./auth/session-manager";
import { createRuntime } from "./app-runtime";

const os = vi.hoisted(() => ({ data: new Map<string,string>(), atVerdict: () => {} }));
vi.mock("react-native", () => ({ Linking: {} }));
vi.mock("./platform/bill-reminders",()=>({billCleanup:{all:async()=>{},changed:async()=>{},observe:async()=>{},zone:async()=>{}}}));
vi.mock("expo-crypto", () => ({ randomUUID: () => { throw Error("unexpected device creation"); } }));
vi.mock("./auth/secure-storage", () => ({ secureStorage: {
  get: async (k:string) => os.data.get(k) ?? null, set: async (k:string,v:string) => os.data.set(k,v),
  remove: async (k:string) => os.data.delete(k),
} }));
vi.mock("./api/android-transport", () => ({ androidTransport: async (input: Request) => {
  const path = new URL(input.url).pathname;
  if (path.endsWith("/reminder-authority")) { os.atVerdict(); return Response.json({allowed:true}); }
  return Response.json(JSON.parse(os.data.get(SESSION_KEY)!).session);
} }));

it("the headless caller discards an allowed answer if the screen withdrew consent during its request", async () => {
  const origin="https://ledger.example", userId="11111111-1111-4111-8111-111111111111", deviceId="22222222-2222-4222-8222-222222222222";
  vi.stubEnv("EXPO_PUBLIC_API_ORIGIN",origin);
  try {
    os.data.set(DEVICE_KEY,deviceId);
    os.data.set(SESSION_KEY,JSON.stringify({origin,sessionToken:"A".repeat(43),session:{authenticated:true,userId,deviceId,refreshAt:"2099-01-01T00:00:00.000Z"}}));
    const ui=createRuntime().manager;
    await ui.restore();
    let write: Promise<unknown> | undefined;
    os.atVerdict=()=>{write=ui.changeNotificationConsent({action:"withdraw",expectedVersion:2}).catch(()=>undefined);};
    const result=await createRuntime().manager.verifyReminderAuthority({userId,deviceId,collectorVersion:1,consentVersion:2});
    await write;
    expect(result).toBe("unavailable");
  } finally {vi.unstubAllEnvs();os.data.clear();}
});
