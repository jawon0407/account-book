import { describe, expect, it, vi } from "vitest";
import { runNotificationGraph, type GraphCandidate } from "./notification-graph";

const example = { title: "합성 입출금", body: "예시상점 오픈뱅킹출금 3,200원 잔액 81,000원" };
const answer: GraphCandidate = { direction: "OUT", amountKrw: 3200, counterparty: "예시상점" };
function setup() {
  return {
    input: { sourcePackage: "com.accountbook.syntheticprobe", read: vi.fn(() => example) },
    deps: {
      current: vi.fn(() => true),
      rule: vi.fn((): GraphCandidate | null => null),
      infer: vi.fn(async (): Promise<unknown> => answer),
    },
  };
}

describe("synthetic-only graph: decisions without a ledger writer", () => {
  it("accepts the supported amount and the observed payee, with model provenance", async () => {
    const {input, deps} = setup();
    expect(await runNotificationGraph(input, deps)).toMatchObject({ decision: "STORE", source: "ON_DEVICE_AI", ...answer });
  });
  it("accepts a confirmed movement with a missing payee but never guesses a name", async () => {
    const { input, deps } = setup();
    deps.infer.mockResolvedValue({...answer, counterparty: null});
    expect(await runNotificationGraph(input, deps)).toMatchObject({ decision: "STORE_NEEDS_METADATA", amountKrw: 3200, counterparty: null });
  });
  it.each([{ ...answer, amountKrw: 81000 }, { ...answer, direction: "IN" }, null])("rejects an unsupported direction, amount or invalid candidate", async candidate => {
    const {input, deps} = setup();
    deps.infer.mockResolvedValue(candidate);
    expect((await runNotificationGraph(input, deps)).decision).toBe("REVIEW_NO_POST");
  });
  it("does not return an invented counterparty with a correct amount", async () => {
    const {input, deps} = setup();
    deps.infer.mockResolvedValue({...answer, counterparty:"없는상점"});
    expect(await runNotificationGraph(input, deps)).toMatchObject({decision:"STORE_NEEDS_METADATA", counterparty:null});
  });
  it("does not post when two different movement amounts are present", async () => {
    const {input, deps} = setup();
    input.read.mockReturnValue({...example, title:"출금 5,000원"});
    expect((await runNotificationGraph(input, deps)).decision).toBe("REVIEW_NO_POST");
  });
  it.each(["출금 3,200원 예정", "출금 3,200원 실패", "출금 3,200원 한도 안내"])("does not post a hypothetical movement: %s", async title => {
    const {input,deps} = setup();
    input.read.mockReturnValue({...example,title});
    expect((await runNotificationGraph(input,deps)).decision).toBe("IGNORE");
    expect(deps.infer).not.toHaveBeenCalled();
  });
  it("uses a known rule without calling inference", async () => {
    const {input, deps} = setup();
    deps.rule.mockReturnValue(answer);
    expect(await runNotificationGraph(input, deps)).toMatchObject({decision:"STORE", source:"RULE"});
    expect(deps.infer).not.toHaveBeenCalled();
  });
  it.each([["카드승인", "IGNORE"], ["카드승인 취소", "IGNORE"], ["인증번호", "IGNORE"], ["광고", "IGNORE"], ["카드 결제예정금액 안내", "REMIND"]])("does not ask AI to read %s", async (title, expected) => {
    const {input, deps} = setup();
    input.read.mockReturnValue({title, body:"3,200원"});
    expect((await runNotificationGraph(input, deps)).decision).toBe(expected);
    expect(deps.infer).not.toHaveBeenCalled();
  });
  it.each(["com.kbstar.kbbank", "com.kakao.talk"])("never reads a real package (%s)", async sourcePackage => {
    const {input, deps} = setup();
    expect((await runNotificationGraph({...input, sourcePackage}, deps)).decision).toBe("IGNORE");
    expect(input.read).not.toHaveBeenCalled();
  });
  it("does not open content when authority is missing", async () => {
    const {input, deps} = setup();
    deps.current.mockReturnValue(false);
    expect((await runNotificationGraph(input, deps)).decision).toBe("IGNORE");
    expect(input.read).not.toHaveBeenCalled();
  });
  it("discards a late model response after revocation", async () => {
    const {input, deps} = setup();
    deps.infer.mockImplementation(async () => { deps.current.mockReturnValue(false); return answer; });
    expect(await runNotificationGraph(input, deps)).toEqual({decision:"IGNORE"});
  });
  it("an unavailable model leaves the case unposted, not a remote retry", async () => {
    const {input, deps} = setup();
    deps.infer.mockRejectedValue(new Error("model unavailable"));
    expect((await runNotificationGraph(input, deps)).decision).toBe("REVIEW_NO_POST");
  });
});
