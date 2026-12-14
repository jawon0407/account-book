import { afterEach, describe, expect, it, vi } from "vitest";
import { NativeClient } from "../api/native-client";
import { SessionManager } from "./session-manager";

const deviceId = "22222222-2222-4222-8222-222222222222";
const userId = "11111111-1111-4111-8111-111111111111";
afterEach(() => vi.useRealTimers());
async function fixture() {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-04T00:00:00Z"));
  const calls: string[] = [], values = new Map<string,string>();
  const session = () => ({authenticated:true,userId,deviceId,refreshAt:new Date(Date.now()+60000).toISOString()});
  let current = session();
  const client = new NativeClient("https://ledger.example", async raw => {
    const path = new URL(new Request(raw).url).pathname; calls.push(path);
    let value: unknown;
    if(path.endsWith("/sign-in")) value={sessionToken:"A".repeat(43),session:current};
    else if(path.endsWith("/refresh")) { current=session(); value={sessionToken:"B".repeat(42)+"A",session:current}; }
    else if(path.endsWith("/session")) value=current;
    else if(path.endsWith("/sign-out")) value={signedOut:true};
    else value={state:"active_here",version:1};
    return new Response(JSON.stringify(value),{headers:{"content-type":"application/json"}});
  });
  const manager=new SessionManager(client,{get:async k=>values.get(k)??null,set:async(k,v)=>{values.set(k,v);},remove:async k=>{values.delete(k);}},()=>deviceId);
  await manager.restore(); await manager.signIn("a@example.test","password-password");
  return {manager,calls};
}
describe("capture and credential rotation ordering",()=>{
  it.each(["foreground","api"])("awaits native stop before %s rotation",async mode=>{
    const f=await fixture(); let finish!:()=>void;
    const stop=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;}));
    f.manager.bindCaptureRotation(stop); vi.setSystemTime(new Date("2026-11-04T00:01:01Z"));
    const pending=mode==="foreground"?f.manager.revalidate():f.manager.collectorState();
    await vi.advanceTimersByTimeAsync(0);
    expect(stop).toHaveBeenCalledOnce(); expect(f.calls.some(x=>x.endsWith("/refresh"))).toBe(false);
    finish(); await pending;
    expect(f.calls.filter(x=>x.endsWith("/refresh"))).toHaveLength(1);
    expect(f.manager.snapshot()).toMatchObject({status:"ready",userId});
  });
  it("does not rotate after unconfirmed native stop",async()=>{
    const f=await fixture(); f.manager.bindCaptureRotation(async()=>{throw Error("STOP_FAILED");});
    vi.setSystemTime(new Date("2026-11-04T00:01:01Z"));
    await expect(f.manager.revalidate()).rejects.toMatchObject({code:"AUTH_SESSION_EXPIRED"});
    expect(f.calls.some(x=>x.endsWith("/refresh"))).toBe(false);
    expect(f.manager.snapshot().status).toBe("signed_out");
  });
  it("does not rotate a late stop result after logout",async()=>{
    const f=await fixture(); let finish!:()=>void;
    f.manager.bindCaptureRotation(()=>new Promise<void>(resolve=>{finish=resolve;}));
    vi.setSystemTime(new Date("2026-11-04T00:01:01Z"));
    const pending=f.manager.revalidate(); const rejected=expect(pending).rejects.toMatchObject({code:"SESSION_CHANGED"});
    await vi.advanceTimersByTimeAsync(0); const logout=f.manager.signOut(); finish();
    await rejected; await logout;
    expect(f.calls.some(x=>x.endsWith("/refresh"))).toBe(false);
  });
});
