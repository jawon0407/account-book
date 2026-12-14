const { test } = require("node:test");
const assert = require("node:assert/strict");
const { credentials, selectLogin, emptyLedger, prepareForwardStatus, verifyInstalledPilotApk } = require("./prepare-device.cjs");

test("the former APK remains usable for Kakao and Toss, but cannot prepare KB or an unknown mode", () => {
  const previous="907c86c9106f5b983d007ebf645f2664ceb391f5087868706248c62380a4d254";
  assert.equal(verifyInstalledPilotApk(previous,"KAKAO"),true);
  assert.equal(verifyInstalledPilotApk(previous,"TOSS"),true);
  assert.equal(verifyInstalledPilotApk(previous,"KB"),false);
  assert.equal(verifyInstalledPilotApk(previous,"KB,TOSS"),false);
  assert.equal(verifyInstalledPilotApk("a".repeat(64),"KB"),false);
});

test("the verified three-bank APK prepares KB without invalidating prior bank modes", () => {
  const verified="9dc2b330f059e4ae01d7787255a5fc58fc3df7219d56410798209c94ed2c7188";
  for(const mode of ["KB","KAKAO","TOSS","LEDGER"])assert.equal(verifyInstalledPilotApk(verified,mode),true);
  assert.equal(verifyInstalledPilotApk(verified,"KB,TOSS"),false);
});

const packageName = "com.accountbook.dev.kbpilot";
function node(values) {
  const tags = { package: packageName, class: "android.widget.TextView", enabled: "true",
    password: "false", bounds: "[10,20][40,60]", text: "", ...values };
  return "<node "+Object.entries(tags).map(([k,v])=>`${k}="${v}"`).join(" ")+" />";
}
const tree = (...nodes) => "<hierarchy>"+nodes.join("")+"</hierarchy>";
const email = node({ class:"android.widget.EditText", text:"이메일을 입력해주세요." });
const pw = node({ class:"android.widget.EditText", password:"true", text:"비밀번호를 입력해주세요." });
const login = node({ text:"로그인" });

test("cleanup only owns the originally mapped endpoint, not a replaced destination", () => {
  assert.equal(prepareForwardStatus("UsbFfs tcp:3420 tcp:3420\r\n"),"owned");
  assert.equal(prepareForwardStatus("UsbFfs tcp:3420 tcp:4320\r\n"),"different");
  assert.equal(prepareForwardStatus("UsbFfs tcp:4320 tcp:3420\r\n"),"missing");
  assert.equal(prepareForwardStatus("UsbFfs tcp:3420 tcp:3420\nUsbFfs tcp:3420 tcp:4320\n"),"different");
  assert.equal(prepareForwardStatus(""),"missing");
});

test("does not accept arbitrary or shell-composed credentials", () => {
  const valid = {email:"rehearsal-0123456789abcdef@example.test",password:"0123456789abcdef".repeat(4)};
  assert.deepEqual(credentials(JSON.stringify(valid)),valid);
  assert.throws(() => credentials(JSON.stringify({...valid,email:"family@example.test"})));
  assert.throws(() => credentials(JSON.stringify({...valid,password:"A;".repeat(21)+"X"})));
  assert.throws(() => credentials(JSON.stringify({...valid,user:"unexpected"})));
});

test("only types on the pilot login form and never replaces an existing address", () => {
  assert.deepEqual(selectLogin(tree(email,pw,login)).email,[25,40]);
  assert.equal(selectLogin(tree(email,pw,node({text:"로그인",package:"other.app"}))),null);
  assert.equal(selectLogin(tree(email,pw,node({text:"로그인",enabled:"false"}))),null);
  assert.equal(selectLogin(tree(node({class:"android.widget.EditText",text:"existing@example.test"}),pw,login)),null);
});

test("empty result is not inferred from a background app, home, or a fetch failure", () => {
  const nav = node({"content-desc":"장부"});
  const label = node({text:"거래 내역"});
  const empty = node({text:"아직 기록된 거래가 없어요"});
  assert.equal(emptyLedger(tree(nav,label,empty)),true);
  assert.equal(emptyLedger(tree(nav,node({text:"이번 달에 기록한 거래가 없어요."}))),false);
  assert.equal(emptyLedger(tree(nav,label,node({text:"다시 시도"}))),false);
  assert.equal(emptyLedger(tree(nav,label,empty,node({text:"거래 내역을 불러오지 못했어요."}))),false);
  assert.equal(emptyLedger(tree(nav,label,node({text:"아직 기록된 거래가 없어요",package:"other.app"}))),false);
  const filtered = node({text:"이 조건에 해당하는 거래가 없어요"});
  assert.equal(emptyLedger(tree(nav,label,filtered)),false);
  assert.equal(emptyLedger(tree(nav,label,filtered,node({text:"PC와 같은 계정의 거래가 이곳에 표시돼요."}))),true);
});
