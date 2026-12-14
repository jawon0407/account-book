// QA only: a temporary operator passes one disposable credential in process stdin.
// No screenshots, UI dumps, credentials or device identifiers are written to disk/logs.
const { execFileSync } = require("node:child_process");
const { createInterface } = require("node:readline");
const { setTimeout: wait } = require("node:timers/promises");
const { resolve } = require("node:path");

const pkg = "com.accountbook.dev.kbpilot";
const formerApkHash = "907c86c9106f5b983d007ebf645f2664ceb391f5087868706248c62380a4d254";
const threeBankApkHash = "9dc2b330f059e4ae01d7787255a5fc58fc3df7219d56410798209c94ed2c7188";
const adb = resolve(__dirname, "../../../output/mobile-local/tools/platform-tools/adb.exe");
const endpoint = "tcp:3420";
const equals = (node, text) => node.text === text || node["content-desc"] === text;

function verifyInstalledPilotApk(hash, mode) {
  if (typeof hash !== "string" || !/^[0-9a-f]{64}$/u.test(hash)) return false;
  if (mode === "KB") return hash === threeBankApkHash;
  return ["KAKAO","TOSS","LEDGER"].includes(mode) &&
    (hash === formerApkHash || hash === threeBankApkHash);
}

function prepareForwardStatus(list) {
  const entries=list.split(/\r?\n/).map(row=>row.trim().split(/\s+/u))
    .filter(([,source])=>source===endpoint);
  if(entries.length===0)return "missing";
  return entries.length===1 && entries[0].length===3 && entries[0][2]===endpoint?"owned":"different";
}
function removePreparedForward(device) {
  const status=prepareForwardStatus(device("reverse","--list"));
  if(status==="different")throw Error("FORWARD_CHANGED");
  if(status==="owned"){
    device("reverse","--remove",endpoint);
    if(prepareForwardStatus(device("reverse","--list"))!=="missing")throw Error("FORWARD_REMAINS");
  }
}

function credentials(line) {
  if (typeof line !== "string" || line.length > 250) throw Error("CREDENTIAL_SHAPE");
  const x = JSON.parse(line);
  if (!x || Object.keys(x).length !== 2 || typeof x.email !== "string" ||
    typeof x.password !== "string" || !/^rehearsal-[0-9a-f]{16}@example\.test$/.test(x.email) ||
    !/^[0-9a-f]{64}$/.test(x.password)) throw Error("CREDENTIAL_SHAPE");
  return { email: x.email, password: x.password };
}

function targetNodes(xml) {
  const tree = xml.match(/<hierarchy\b[\s\S]*?<\/hierarchy>/)?.[0];
  if (!tree) throw Error("NO_UI_TREE");
  return [...tree.matchAll(/<node\s+([^>]+)>/g)].map((m) =>
    Object.fromEntries([...m[1].matchAll(/([a-zA-Z][\w-]*)="([^"]*)"/g)].map(x=>[x[1],x[2]]))
  ).filter(n=>n.package===pkg);
}
function position(node) {
  const b = node?.bounds?.match(/^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/);
  if (!b || +b[1]>=+b[3] || +b[2]>=+b[4]) return null;
  return [Math.floor((+b[1] + +b[3]) / 2), Math.floor((+b[2] + +b[4]) / 2)];
}
function one(nodes) {
  const unique = new Map(nodes.map(x => [x.bounds,x]));
  return unique.size === 1 ? [...unique.values()][0] : null;
}
function button(nodes, label) {
  const matches = nodes.filter(n=>n.enabled==="true" && equals(n,label));
  const clickable = matches.filter(n=>n.clickable==="true");
  return position(one(clickable.length ? clickable : matches));
}
function edit(nodes, password) {
  return one(nodes.filter(x=>x.enabled==="true" && x.class==="android.widget.EditText" &&
    (x.password==="true")===password));
}
function vacant(node, placeholder) {
  return node && (!node.text || node.text===placeholder || node.hint===node.text);
}
function selectLogin(xml) {
  const n = targetNodes(xml), email=edit(n,false), pw=edit(n,true);
  const go=button(n,"로그인");
  if (!vacant(email,"이메일을 입력해주세요.") || !vacant(pw,"비밀번호를 입력해주세요.") || !go) return null;
  return {email:position(email),password:position(pw),go};
}
function emptyLedger(xml) {
  const n=targetNodes(xml);
  const visible=(label)=>n.some(x=>equals(x,label));
  // The pilot defaults to a direction filter. Accept its confirmed empty screen
  // only alongside the server runner's independent full-ledger zero count.
  return n.some(x=>equals(x,"거래 내역")) &&
    (visible("아직 기록된 거래가 없어요") ||
      (visible("이 조건에 해당하는 거래가 없어요") && visible("PC와 같은 계정의 거래가 이곳에 표시돼요."))) &&
    !n.some(x=>/불러오지 못|다시 시도|불러오는 중/.test(x.text||""));
}

function exec(args,input) {
  return execFileSync(adb,args,{ input, encoding:"utf8",timeout:12000,maxBuffer:2*1024*1024,
    windowsHide:true,stdio:[input===undefined?"ignore":"pipe","pipe","pipe"] });
}
async function run() {
  const control=createInterface({input:process.stdin,crlfDelay:Infinity});
  const commands=control[Symbol.asyncIterator]();
  let signIn;
  try {signIn=credentials((await commands.next()).value);}
  catch {
    control.close();
    process.stdin.pause();
    console.error("DEVICE_PREPARE_STOPPED INPUT");
    process.exitCode=1;
    return;
  }
  const {email,password}=signIn;
  const list=exec(["devices"]).split(/\r?\n/);
  const ids=list.map(x=>x.match(/^([A-Za-z0-9._:-]+)\s+device\s*$/)?.[1]).filter(Boolean);
  if(ids.length!==1) throw Error("PHONE_COUNT");
  const device=(...args)=>exec(["-s",ids[0],...args]);
  const shell=(line)=>exec(["-s",ids[0],"shell"],line+"\nexit\n");
  let linked=false, stage="PREFLIGHT";
  const inspectOff=()=>{
    const access=device("shell","settings","get","secure","enabled_notification_listeners");
    if(/(?:^|:)com\.accountbook\.dev\.kbpilot\//.test(access)) throw Error("LISTENER_ON");
  };
  const assertForeground=()=>{
    if(!device("shell","dumpsys","window").split(/\r?\n/).some(x=>
      x.includes("mCurrentFocus") && x.includes(pkg+"/"))) throw Error("PHONE_SCREEN");
  };
  const ui=()=>{assertForeground();return device("exec-out","uiautomator","dump","/dev/stdout");};
  const tap=(xy)=>{if(!xy)throw Error("CONTROL");assertForeground();device("shell","input","tap",...xy.map(String));};
  const poll=async(f, milliseconds=20000)=>{
    const end=Date.now()+milliseconds;
    while(Date.now()<end){const result=f(ui());if(result)return result;await wait(650);}
    throw Error("SCREEN_NOT_READY");
  };
  const imeShown=()=>/\bmInputShown\s*=\s*true\b/.test(device("shell","dumpsys","input_method"));
  async function hideIme() {
    assertForeground();
    if(!imeShown()) return;
    device("shell","input","keyevent","KEYCODE_BACK");
    const end=Date.now()+4000;
    while(imeShown() && Date.now()<end)await wait(175);
    assertForeground();
    if(imeShown())throw Error("IME_STILL_VISIBLE");
  }
  function type(node, idx, secret) {
    tap(position(node));
    const field=edit(targetNodes(ui()),idx);
    if(field?.focused!=="true" || !vacant(field,idx?"비밀번호를 입력해주세요.":"이메일을 입력해주세요.")) throw Error("FIELD_NOT_READY");
    // Validated ASCII only. The secret is stdin to adb, never an argv item.
    shell("input text "+secret);
  }
  try {
    inspectOff();
    const path=device("shell","pm","path","--user","current",pkg).match(/^package:(\/data\/app\/[^\s]+\/base\.apk)\s*$/m)?.[1];
    if(!path || !verifyInstalledPilotApk(device("shell","sha256sum",path).split(/\s+/)[0],process.argv[2])) throw Error("APK_MISMATCH");
    const mapping=device("reverse","--list");
    if(prepareForwardStatus(mapping)!=="missing") throw Error("FORWARD_ALREADY_PRESENT");
    assertForeground();
    device("reverse","--no-rebind",endpoint,endpoint);linked=true;
    if(prepareForwardStatus(device("reverse","--list"))!=="owned") throw Error("NO_FORWARD");
    stage="OLD_SESSION";
    const expired=button(targetNodes(ui()),"이 기기에서 로그아웃");
    if(expired){tap(expired);await wait(700);}
    stage="LOGIN_FORM";
    await poll(selectLogin);
    const remember=targetNodes(ui()).find(n=>equals(n,"이메일 저장") && n.checked==="true");
    if(remember){tap(position(remember));await poll(selectLogin);}
    stage="ENTER_EMAIL";
    type(edit(targetNodes(ui()),false),false,email);
    stage="ENTER_PASSWORD";
    await hideIme();
    type(edit(targetNodes(ui()),true),true,password);
    stage="LOGIN_SUBMIT";
    await hideIme();
    const nodes=targetNodes(ui());
    if (!nodes.some(n=>n.class==="android.widget.EditText"&&n.text===email) || !edit(nodes,true)?.text) throw Error("INPUT_NOT_VERIFIED");
    tap(button(nodes,"로그인"));
    stage="OPEN_LEDGER";
    const tab=await poll(tree=>button(targetNodes(tree),"장부"),35000);
    tap(tab);
    stage="EMPTY_LEDGER";
    await poll(emptyLedger,35000);
    inspectOff();
    console.log("DEVICE_SETUP_OK");
    stage="KEEP_OPEN";
    for await(const cmd of { [Symbol.asyncIterator]:()=>commands }){
      if(cmd.trim()==="stop")break;
      throw Error("UNEXPECTED_CONTROL");
    }
  } catch {
    console.error("DEVICE_PREPARE_STOPPED "+stage);
    process.exitCode=1;
  } finally {
    control.close();
    if(linked){
      try {removePreparedForward(device);}
      catch {console.error("DEVICE_FORWARD_CLEANUP_NOT_CONFIRMED");process.exitCode=1;}
    }
  }
}
module.exports={credentials,selectLogin,emptyLedger,prepareForwardStatus,verifyInstalledPilotApk};
if(require.main===module)run().catch(()=>{console.error("DEVICE_PREPARE_STOPPED INPUT");process.exitCode=1;});
