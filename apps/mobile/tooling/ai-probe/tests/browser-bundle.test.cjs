const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const js = fs.readFileSync(path.join(__dirname, "../build/probe-assets/graph.js"), "utf8");
async function runProbe(answer) {
  let calls=0, done;
  const result = new Promise(resolve => { done=resolve; });
  const box = {
    crypto: require("node:crypto").webcrypto, TextEncoder, TextDecoder, URL, URLSearchParams,
    AbortController, AbortSignal, ReadableStream, WritableStream, TransformStream, setTimeout, clearTimeout,
    performance, structuredClone, atob, btoa, DOMException, Headers, Request, Response, queueMicrotask,
    Probe: {
      active: () => true,
      frame: () => JSON.stringify({title:"합성 KB 거래",body:"모의상점 전자금융입금 700원 잔액 93,000원"}),
      requestInference: () => { calls++; queueMicrotask(() => box.receiveProbeAnswer(answer)); },
      finish: (raw, kind, candidate, route) => done({actual:JSON.parse(raw),kind,candidate,route,calls}),
    },
  };
  box.self = box.window = box;
  vm.runInNewContext(js,box,{filename:"packaged-graph.js"});
  return result;
}
test("packaged browser graph reaches bridge, checks evidence and completes without fetch, Node or Metro", async () => {
  const {actual,calls}=await runProbe(JSON.stringify({direction:"IN",amountKrw:700,counterparty:"모의상점"}));
  assert.deepEqual(actual,{decision:"STORE",source:"ON_DEVICE_AI",direction:"IN",amountKrw:700,counterparty:"모의상점"});
  assert.equal(calls,1);
});
for (const [answer,kind] of [
  ["", "EMPTY"], ["not JSON", "JSON"], ["```json\n{}\n```","SCHEMA"],
  ['{"direction":"IN","amountKrw":"700","counterparty":"example"}',"SCHEMA"],
]) {
  test("withhold invalid answer values from the grader: "+kind, async () => {
    const result=await runProbe(answer);
    assert.equal(result.actual.decision,"REVIEW_NO_POST");
    assert.equal(result.kind,kind);
    assert.equal(result.candidate,"");
  });
}
test("preserve the typed candidate for independent local scoring even when graph rejects its amount",async()=>{
  const wrong={direction:"IN",amountKrw:93000,counterparty:"모의상점"};
  const result=await runProbe(JSON.stringify(wrong));
  assert.equal(result.actual.decision,"REVIEW_NO_POST");
  assert.equal(result.kind,"TYPED");
  assert.deepEqual(JSON.parse(result.candidate),wrong);
});
const correct = '{"direction":"IN","amountKrw":700,"counterparty":"모의상점"}';
const wrap = (body, tag = "json") => "```" + tag + "\n" + body + "\n```";
for (const [label, answer] of [
  ["json", wrap(correct)], ["untagged", wrap(correct, "")],
  ["CRLF and outer whitespace", " \r\n" + wrap(correct, "JSON").replaceAll("\n", "\r\n") + "\t"],
]) {
  test("one complete JSON fence reaches normal scoring: " + label, async () => {
    const {actual, kind} = await runProbe(answer);
    assert.equal(kind, "TYPED");
    assert.deepEqual(actual, {decision:"STORE",source:"ON_DEVICE_AI",direction:"IN",amountKrw:700,counterparty:"모의상점"});
  });
}
for (const [label, answer] of [
  ["prefix", "결과:\n" + wrap(correct)], ["suffix", wrap(correct) + "\n끝"],
  ["two blocks", wrap(correct) + "\n" + wrap(correct)], ["two objects", wrap(correct + "\n" + correct)],
  ["unclosed", "```json\n" + correct], ["inline", "```json " + correct + " ```"],
  ["non-JSON tag", wrap(correct, "javascript")], ["array", wrap("[" + correct + "]")],
  ["wrong field type", wrap(correct.replace(":700", ':"700"'))],
  ["invalid JSON", wrap(correct.slice(0, -1))], ["text inside block", wrap("결과:\n" + correct)],
]) {
  test("do not extract a candidate from " + label, async () => {
    const {actual, candidate} = await runProbe(answer);
    assert.equal(actual.decision, "REVIEW_NO_POST");
    assert.equal(candidate, "");
  });
}
test("a fenced balance is still not the transaction amount", async () => {
  const {actual, kind, candidate} = await runProbe(wrap(correct.replace(":700", ":93000")));
  assert.equal(kind, "TYPED");
  assert.equal(actual.decision, "REVIEW_NO_POST");
  assert.equal(JSON.parse(candidate).amountKrw, 93000);
});
test("the developer can distinguish unwrapping from direct parsing, even when the payload fails", async () => {
  for (const [input, route, kind] of [
    [correct,"DIRECT","TYPED"], [wrap(correct),"UNWRAPPED","TYPED"],
    [wrap("not JSON"),"UNWRAPPED","JSON"], ["```json\n"+correct,"DIRECT","FENCE"],
  ]) {
    const result = await runProbe(input);
    assert.equal(result.route, route);
    assert.equal(result.kind, kind);
  }
});
