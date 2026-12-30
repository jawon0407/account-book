import { afterEach, describe, expect, it, vi } from "vitest";
import { NOTIFICATION_NOTICE_VERSION } from "@account-book/contracts";
import type { BankPilotSource } from "@account-book/contracts";
import { BackgroundRuntime, type BackgroundNativePort } from "./background-runtime";
import type { AccessScope } from "./notification-access";

function fixture(syntheticOnly = true) {
  let scope: AccessScope | null = {origin:"https://example.test",userId:"a",deviceId:"b",generation:1};
  let epoch=0, running=false;
  const native={
    syntheticCaptureOnly:syntheticOnly,
    prepareBackgroundCapture:vi.fn(async()=>{running=false;return ++epoch;}),
    startBackgroundCapture:vi.fn(async (...[, , , , , , ticket]: Parameters<BackgroundNativePort["startBackgroundCapture"]>)=>{
      if(ticket!==epoch)return false;running=true;return true;
    }),
    stopBackgroundCapture:vi.fn(async()=>{epoch++;running=false;}),
    backgroundCaptureSnapshot:vi.fn(async()=>({running,parsed:0,unrecognized:0,stored:0,reason:null as string|null,syntheticOnly:true})),
  };
  const api={
    collectorState:vi.fn(async()=>({state:"active_here",version:1})),
    notificationConsent:vi.fn(async()=>({state:"granted",version:1,noticeVersion:NOTIFICATION_NOTICE_VERSION})),
    startBackgroundCapture:vi.fn(async(port:typeof native,authority:{collectorVersion:number;consentVersion:number},ticket:number,current:()=>boolean,pilotSource?:BankPilotSource)=>{
      if(!current())return false;
      return await port.startBackgroundCapture("https://example.test","synthetic","a","b",authority.collectorVersion,authority.consentVersion,ticket,pilotSource ?? null);
    }),
  };
  const access={getStatus:vi.fn(async()=>({available:true,accessGranted:true,listenerConnected:true})),openSettings:vi.fn(async()=>true)};
  const model=new BackgroundRuntime(()=>scope,api,access,native);
  return {model,native,api,access,changeScope:()=>{scope=null;},running:()=>running};
}
afterEach(()=>vi.useRealTimers());

describe("explicit background capture lifecycle",()=>{
  it("passes the chosen bank to native only for an explicitly selected live trial", async()=>{
    vi.useFakeTimers(); const f=fixture(false);
    await f.model.prepareStart()();
    expect(f.native.startBackgroundCapture).not.toHaveBeenCalled();
    await f.model.prepareStart("com.kakaobank.channel")();
    expect(f.native.startBackgroundCapture.mock.calls[0]?.at(-1)).toBe("com.kakaobank.channel");
    await f.model.stop();
    await f.model.prepareStart("viva.republica.toss")();
    expect(f.native.startBackgroundCapture.mock.calls[1]?.at(-1)).toBe("viva.republica.toss");
    await f.model.stop();
  });
  it("does not turn a synthetic build into a live trial by passing a bank", async()=>{
    const f=fixture();
    await f.model.prepareStart("com.kakaobank.channel")();
    expect(f.native.prepareBackgroundCapture).not.toHaveBeenCalled();
  });
  it("shows the last non-sensitive checkpoint after a background delivery fails without restarting", async()=>{
    vi.useFakeTimers(); const f=fixture();
    await f.model.prepareStart()(); f.model.setVisible(false);
    const stopped={running:false,parsed:0,unrecognized:0,stored:0,syntheticOnly:false,reason:"delivery_unconfirmed",stage:"sending"};
    f.native.backgroundCaptureSnapshot.mockResolvedValue(stopped);
    f.model.setVisible(true); await vi.advanceTimersByTimeAsync(0);
    expect(f.model.snapshot().phase).toBe("error");
    expect(f.model.snapshot().notice).toContain("이미 저장됐을 수 있어요");
    expect(f.model.snapshot()).toMatchObject({checkpoint:"서버 전송 시도"});
    expect(f.api.startBackgroundCapture).toHaveBeenCalledOnce();
  });
  it.each([
    ["authority_unavailable", "received", "대상 알림 수신 · 권한 확인 단계", "읽지 않았어요", "전송하지 않았어요"],
    ["authority_unavailable_after_read", "parsed", "입출금 판독 완료", "전송하지 않았어요", "읽지 않았어요"],
  ])("explains a possible recording gap for %s without retrying", async (reason, stage, checkpoint, notice, wrong) => {
    vi.useFakeTimers();
    const f = fixture(false);
    await f.model.prepareStart("com.kbstar.kbbank")();
    f.model.setVisible(false);
    const stopped = { running:false, parsed:0, unrecognized:0, stored:0, syntheticOnly:false, reason, stage };
    f.native.backgroundCaptureSnapshot.mockResolvedValue(stopped);
    f.model.setVisible(true);
    await vi.advanceTimersByTimeAsync(10000);
    const state = f.model.snapshot();
    expect(state).toMatchObject({ phase:"error", checkpoint });
    expect(state.notice).toContain(notice);
    expect(state.notice).not.toContain(wrong);
    expect(state.notice).toContain("빠진 거래가 있을 수 있어요");
    expect(state.notice).not.toContain("이미 저장됐을 수 있어요");
    expect(f.api.startBackgroundCapture).toHaveBeenCalledOnce();
  });
  it("waits for the server close even after returning to the app and preserves an uncertain result",async()=>{
    vi.useFakeTimers();const f=fixture();
    const stopped={running:false,parsed:0,unrecognized:0,stored:0,syntheticOnly:false};
    f.native.backgroundCaptureSnapshot.mockResolvedValueOnce({...stopped,reason:"pilot_closing"})
      .mockResolvedValue({...stopped,reason:"pilot_close_unconfirmed"});
    await f.model.prepareStart()();expect(f.model.snapshot().phase).toBe("stopping");
    f.model.setVisible(false);f.model.setVisible(true);await vi.advanceTimersByTimeAsync(0);
    expect(f.model.snapshot().phase).toBe("error");expect(f.model.snapshot().notice).toContain("서버 종료");
    expect(f.api.startBackgroundCapture).toHaveBeenCalledOnce();
  });
  it("does not report a successful manual pilot stop without the server acknowledgement",async()=>{
    const f=fixture();Object.assign(f.native,{syntheticCaptureOnly:false});
    await f.model.prepareStart()();f.native.stopBackgroundCapture.mockRejectedValue(Error("no response"));
    await f.model.stop();expect(f.model.snapshot().notice).toContain("서버");expect(f.model.snapshot().phase).toBe("error");
  });
  it.each([["pilot_complete","1건"],["pilot_expired","10분"]])("reports %s as a normal stop",async(reason,hint)=>{
    const f=fixture();
    f.native.backgroundCaptureSnapshot.mockResolvedValue({running:false,parsed:0,unrecognized:0,stored:0,reason,syntheticOnly:false});
    await f.model.prepareStart()();
    expect(f.model.snapshot().phase).toBe("stopped");expect(f.model.snapshot().notice).toContain(hint);
    expect(f.api.startBackgroundCapture).toHaveBeenCalledOnce();
  });
  it("stops before credential rotation and keeps explicit restart guidance",async()=>{
    const f=fixture();await f.model.prepareStart()();await f.model.stopForCredentialRotation();
    expect(f.running()).toBe(false);expect(f.model.snapshot()).toMatchObject({phase:"stopped"});
    expect(f.model.snapshot().notice).toContain("인증을 갱신");
    expect(f.api.startBackgroundCapture).toHaveBeenCalledOnce();
  });
  it("blocks rotation when native stop cannot be confirmed",async()=>{
    const f=fixture();await f.model.prepareStart()();f.native.stopBackgroundCapture.mockRejectedValue(Error("FAILED"));
    await expect(f.model.stopForCredentialRotation()).rejects.toThrow("CAPTURE_STOP_UNCONFIRMED");
    expect(f.model.snapshot().notice).toContain("Android 설정");
  });
  it("keeps capture running when hidden but stops UI polling and never starts on return",async()=>{
    vi.useFakeTimers();const f=fixture();await f.model.prepareStart()();
    expect(f.model.snapshot().phase).toBe("running");
    f.model.setVisible(false);const count=f.native.backgroundCaptureSnapshot.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10000);
    expect(f.native.backgroundCaptureSnapshot).toHaveBeenCalledTimes(count);
    expect(f.running()).toBe(true);
    f.model.setVisible(true);await vi.advanceTimersByTimeAsync(0);
    expect(f.api.startBackgroundCapture).toHaveBeenCalledOnce();
    await f.model.stop();f.model.setVisible(true);await vi.advanceTimersByTimeAsync(10000);
    expect(f.running()).toBe(false);expect(f.api.startBackgroundCapture).toHaveBeenCalledOnce();
  });
  it.each(["collector","consent","permission","listener","malformed"])("does not start without %s",async kind=>{
    const f=fixture();
    if(kind==="collector")f.api.collectorState.mockResolvedValue({state:"active_elsewhere",version:2});
    if(kind==="consent")f.api.notificationConsent.mockResolvedValue({state:"withdrawn",version:2,noticeVersion:NOTIFICATION_NOTICE_VERSION});
    if(kind==="permission")f.access.getStatus.mockResolvedValue({available:true,accessGranted:false,listenerConnected:true});
    if(kind==="listener")f.access.getStatus.mockResolvedValue({available:true,accessGranted:true,listenerConnected:false});
    if(kind==="malformed")f.native.prepareBackgroundCapture.mockResolvedValue(NaN);
    await f.model.prepareStart()();expect(f.api.startBackgroundCapture).not.toHaveBeenCalled();
    expect(f.running()).toBe(false);expect(f.model.snapshot().phase).toBe("error");
  });
  it.each(["stop","account"])("discards pending server authorization after %s",async action=>{
    const f=fixture();let finish!:(x:{state:string;version:number})=>void;
    f.api.collectorState.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
    const pending=f.model.prepareStart()();await vi.waitFor(()=>expect(finish).toBeTypeOf("function"));
    if(action==="stop")await f.model.stop();else f.changeScope();
    finish({state:"active_here",version:1});await pending;
    expect(f.api.startBackgroundCapture).not.toHaveBeenCalled();expect(f.running()).toBe(false);
  });
  it("does not stop a newer run when an old native start resolves late",async()=>{
    const f=fixture();let finish!:(x:boolean)=>void;
    f.api.startBackgroundCapture.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const first=f.model.prepareStart()();await vi.waitFor(()=>expect(finish).toBeTypeOf("function"));
    await f.model.stop();await f.model.prepareStart()();const stops=f.native.stopBackgroundCapture.mock.calls.length;
    finish(false);await first;
    expect(f.native.stopBackgroundCapture).toHaveBeenCalledTimes(stops);
    expect(f.running()).toBe(true);expect(f.model.snapshot().phase).toBe("running");await f.model.stop();
  });
  it("retains failed stop guidance and hides underlying private errors",async()=>{
    const f=fixture();await f.model.prepareStart()();
    f.native.stopBackgroundCapture.mockRejectedValue(Error("PRIVATE_TOKEN"));await f.model.stop();
    expect(f.model.snapshot().phase).toBe("error");expect(f.model.snapshot().notice).toContain("Android 설정");
    expect(JSON.stringify(f.model.snapshot())).not.toContain("PRIVATE_TOKEN");
  });
  it("shows residence setup recovery and does not silently restart",async()=>{
    vi.useFakeTimers();const f=fixture();await f.model.prepareStart()();
    f.native.backgroundCaptureSnapshot.mockResolvedValue({running:false,parsed:0,unrecognized:0,stored:0,reason:"time_setup_required",syntheticOnly:true});
    await vi.advanceTimersByTimeAsync(2000);
    expect(f.model.snapshot()).toMatchObject({phase:"error",recovery:"residence"});
    await vi.advanceTimersByTimeAsync(10000);expect(f.api.startBackgroundCapture).toHaveBeenCalledOnce();await f.model.stop();
  });
  it.each([
    ["delivery_unconfirmed", "이미 저장됐을 수 있어요"],
    ["time_review_required", "이 알림을 저장하지 못했어요"],
  ])("distinguishes %s without sending users to residence settings", async (reason, guidance) => {
    const f = fixture();
    f.native.backgroundCaptureSnapshot.mockResolvedValue({ running:false, parsed:0, unrecognized:0, stored:0, reason, syntheticOnly:true });
    await f.model.prepareStart()();
    expect(f.model.snapshot().notice).toContain(guidance);
    expect(f.model.snapshot().recovery).toBeUndefined();
  });
  it("bounds a hung native start and invalidates its ticket without automatic retries",async()=>{
    vi.useFakeTimers();const f=fixture();let finish!:(x:boolean)=>void;
    f.api.startBackgroundCapture.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const pending=f.model.prepareStart()();await vi.advanceTimersByTimeAsync(8001);await pending;
    expect(f.model.snapshot().phase).toBe("error");expect(f.running()).toBe(false);
    finish(true);await vi.advanceTimersByTimeAsync(10000);expect(f.model.snapshot().phase).toBe("error");
    expect(f.api.startBackgroundCapture).toHaveBeenCalledOnce();
  });
});
