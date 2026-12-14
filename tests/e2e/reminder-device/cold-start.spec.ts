import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, request } from "node:https";
import { setTimeout as wait } from "node:timers/promises";
import { withReminderHttpFixture } from "../../database/support/reminder-fixtures.js";

const pkg = "com.accountbook.dev.reminderprobe", port = "tcp:3419";
function adb(...args: string[]) {
  return execFileSync(process.env.REMINDER_PROBE_ADB ?? "adb", ["-d",...args],
    {encoding:"utf8", windowsHide:true, timeout:15_000, stdio:["ignore","pipe","pipe"]}).trim();
}
async function cold(mode: string, user: string, device: string) {
  const scheduled = adb("shell","am","instrument","-w","-e","mode",mode,"-e","user",user,"-e","device",device,
    pkg+"/com.accountbook.probe.ScheduleProbe");
  const nonce = scheduled.match(/nonce=([a-f0-9-]{36})/)?.[1];
  if (!nonce) throw new Error("Android did not schedule probe: " + scheduled.slice(0,260));
  adb("shell","am","kill",pkg); // background process, not force-stop (which cancels jobs)
  await expect.poll(() => adb("shell","sh","-c",'"pidof '+pkg+' || true"')).toBe("");
  expect(adb("shell","cmd","jobscheduler","run","-f",pkg,"7341")).toContain("Running job");
  for (let i=0;i<90;i++) {
    await wait(500);
    let proof: string;
    try { proof=adb("shell","run-as",pkg,"cat","files/proof"); } catch { continue; }
    if (proof.startsWith(nonce+" ")) return proof.slice(nonce.length+1);
  }
  throw new Error("No proof for this OS job");
}

test("cold Android job reads existing credentials, without refresh or capture", async () => {
  expect(adb("shell","pm","path",pkg)).toContain("base.apk");
  expect(adb("reverse","--list")).not.toMatch(/tcp:(3419|8081)\b/);
  const calls: string[] = [];
  const statuses: number[] = [];
  const ca=readFileSync(process.env.REMINDER_PROBE_PUBLIC_CA ?? "missing-probe-public-ca");
  const proxy = createServer({key:readFileSync("apps/web/certificates/localhost-key.pem"),
    cert:readFileSync("apps/web/certificates/localhost.pem")},(req,res) => {
    // Count paths only; headers, request bodies and tokens are never logged or persisted.
    if(req.method==="GET" && req.url==="/probe-health") {calls.push("diagnostic");res.writeHead(204).end();return;}
    calls.push(req.url === "/api/native/auth/reminder-authority" && req.method === "POST" ? "authority" : "unexpected");
    if (calls.at(-1)!=="authority") {res.writeHead(404).end(); return;}
    const upstream=request({hostname:"127.0.0.1",port:3418,ca,method:"POST",path:req.url,headers:{...req.headers,host:"127.0.0.1:3418"}},
      response=>{statuses.push(response.statusCode ?? 503);res.writeHead(response.statusCode ?? 503,response.headers); response.pipe(res);});
    upstream.on("error",(error:NodeJS.ErrnoException)=>{
      calls.push(["ECONNREFUSED","ECONNRESET","CERT_HAS_EXPIRED","UNABLE_TO_VERIFY_LEAF_SIGNATURE",
        "ERR_TLS_CERT_ALTNAME_INVALID"].includes(error.code ?? "") ? String(error.code) : "upstream-error");
      res.writeHead(503).end();
    }); req.pipe(upstream);
  });
  proxy.on("tlsClientError",()=>calls.push("tls-error"));
  let reversed=false;
  try {
    await new Promise<void>((ok,bad)=>{proxy.once("error",bad);proxy.listen(3419,"127.0.0.1",ok);});
    adb("reverse","--no-rebind",port,port); reversed=true;
    await withReminderHttpFixture(async (_token,scope,_revoke,device) => {
        const digest=await cold("seed",scope.userId,scope.deviceId);
        if(!/^seeded:[a-f0-9]{64}$/.test(digest)) throw new Error("Synthetic SecureStore seed failed: "+digest.slice(0,16));
        await device.bindSelector(digest.slice(7));
        const check=()=>cold("check",scope.userId,scope.deviceId);
        const result=await check(), actual={result,calls:[...calls],statuses:[...statuses]};
        const diagnostic=result==="allowed" ? "" : await cold("diagnose",scope.userId,scope.deviceId);
        expect(actual,diagnostic).toEqual({result:"allowed",calls:["authority"],statuses:[200]});
        await device.replaceCollector();
        expect(await check()).toBe("revoked"); expect(calls).toEqual(["authority","authority"]);
        adb("reverse","--remove",port); reversed=false;
        expect(await check()).toBe("unavailable"); expect(calls).toHaveLength(2);
    });
  } finally {
    try { if(reversed) adb("reverse","--remove",port); }
    finally { proxy.closeAllConnections(); proxy.close(); }
  }
});
