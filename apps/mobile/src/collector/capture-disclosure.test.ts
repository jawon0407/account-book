import {describe,expect,it} from "vitest";
import {bankPilotChoices,captureDisclosure} from "./capture-disclosure";
describe("build-specific capture disclosure",()=>{
  it("does not claim a working test mode when the capture capability is missing",()=>{
    for (const mode of [undefined, {}, {background:true}, {syntheticOnly:false}]) {
      const copy = captureDisclosure(mode);
      expect(copy.scope).toContain("알림 판독을 지원하지 않아요");
      expect(copy.consent).not.toMatch(/합성 전용|판독 시작|시험 거래|서버에 보내요/);
    }
  });
  it("preserves explicit synthetic foreground without background persistence",()=>{
    const copy=captureDisclosure({syntheticOnly:true});expect(copy.scope).toContain("합성 전용");
    expect(copy.lifecycle).toContain("다른 화면·앱으로 이동하면 중지");
  });
  it("requires explicit live build identity rather than assuming it from background capability",()=>{
    expect(captureDisclosure({background:true,syntheticOnly:true}).scope).toContain("합성 전용");
    const copy=captureDisclosure({background:true,syntheticOnly:false});
    expect(copy.scope).toContain("카카오뱅크");expect(copy.scope).toContain("토스");expect(copy.scope).toContain("10분");expect(copy.scope).toContain("1건");
    expect(copy.scope).toContain("실제 알림 제한 시험");expect(copy.scope).toContain("문자·카카오톡은 아직 처리하지 않아요");
    expect(copy.lifecycle).toContain("자동 재시작하지 않아요");
    expect(copy.fields).toContain("계좌 끝 3~4자리");expect(copy.memory).toContain("최대 5초");
    expect(copy.stop).toContain("자동 재전송하지 않으므로");
  });
  it("keeps the original two choices and discloses KB before a fresh local trial",()=>{
    expect(bankPilotChoices).toEqual([
      {source:"com.kakaobank.channel",label:"카카오뱅크"},
      {source:"viva.republica.toss",label:"토스"},
      {source:"com.kbstar.kbbank",label:"KB스타뱅킹"},
    ]);
    const live=captureDisclosure({background:true,syntheticOnly:false});
    expect(live.consent).toContain("KB스타뱅킹");
    expect(live.start).toContain("직접 고른 한 앱");
    expect(live.accessIntro).toContain("선택한 은행 앱 한 곳");
    expect(live.accessIntro).toContain("문자·카카오톡은 처리하지 않아요");
    expect(captureDisclosure({background:true,syntheticOnly:true}).consent).not.toContain("KB스타뱅킹");
  });
});
