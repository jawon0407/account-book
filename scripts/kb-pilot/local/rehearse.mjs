// Disposable local rehearsals; only the separately authorized bridge can contact a device.
import { execFileSync,spawn } from 'node:child_process';
import { randomBytes,createHmac,generateKeyPairSync,randomUUID,X509Certificate } from 'node:crypto';
import { existsSync,readdirSync,readFileSync } from 'node:fs';
import { request } from 'node:https';
import { createServer } from 'node:net';
import { isAbsolute,join } from 'node:path';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { armBank,assertPilotIsolated,bankPilotMode,closeBank,observeBank,removeBankFixture,smokeBank } from './bank-pilot.mjs';
const base=new URL('./',import.meta.url),cwd=fileURLToPath(base);
const {Pool}=createRequire(new URL('../../../packages/database/package.json',base))('pg');
const trial=randomBytes(8).toString('hex'), project='kbtrial'+trial, db='account_book_kbpilot_'+trial;
const secret=()=>randomBytes(32).toString('hex');
const hostEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(PATH|PATHEXT|SystemRoot|WINDIR|USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|COMSPEC)$/i.test(k)));
const env={...hostEnv,TRIAL_DB:db,TRIAL_OWNER_SECRET:secret(),TRIAL_AUTH_SECRET:secret(),TRIAL_JWT_SECRET:secret()};
// Never consult the current Docker context, DOCKER_HOST, .env or a remote SSH/TLS engine.
const host=process.platform==='win32'?'npipe:////./pipe/docker_engine':'unix:///var/run/docker.sock';
const invoke=(args)=>execFileSync('docker',['--host',host,...args],{cwd,env,stdio:['ignore','pipe','pipe'],encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:1024*1024}).trim();
const compose=(...args)=>invoke(['compose','--env-file',fileURLToPath(new URL('empty.env',base)),'-f','compose.yaml','--project-name',project,...args]);
const endpoint='http://127.0.0.1:45420/auth/v1';
const prepareMinutes=15;
function authToken(role='service_role'){
  const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const data=b64({alg:'HS256',typ:'JWT'})+'.'+b64({role,exp:Math.floor(Date.now()/1000)+(role==='anon'?(prepareMinutes+1)*60:120)});
  return data+'.'+createHmac('sha256',env.TRIAL_JWT_SECRET).update(data).digest('base64url');
}
async function call(path,method,body,token){
  return fetch(endpoint+path,{method,redirect:'error',signal:AbortSignal.timeout(3000),
    headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
    ...(body?{body:JSON.stringify(body)}:{})});
}
let owned=false,stage='preflight';
const root=new URL('../../../',base);
const smokeOrigin='https://localhost:3420';
const apiOrigin='http://127.0.0.1:45422';
const repoPath=relative=>fileURLToPath(new URL(relative,root));
const freePort=port=>new Promise((resolve,reject)=>{
  const probe=createServer();
  probe.once('error',reject).listen({port,host:'127.0.0.1',exclusive:true},()=>probe.close(resolve));
});
function assertOwnListeners(api,bff){
  assert.equal(process.platform,'win32');
  assert.ok(Number.isInteger(api.pid)&&Number.isInteger(bff.pid));
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    `$ErrorActionPreference='Stop'; $listen=@(Get-NetTCPConnection -State Listen -LocalPort 3420,45422); if($listen.Count -ne 2 -or @($listen | Where-Object { $_.LocalAddress -eq '127.0.0.1' -and (($_.LocalPort -eq 3420 -and $_.OwningProcess -eq ${bff.pid}) -or ($_.LocalPort -eq 45422 -and $_.OwningProcess -eq ${api.pid})) }).Count -ne 2){ exit 1 }`],
  {env:hostEnv,stdio:'ignore',windowsHide:true,timeout:5000});
  assert.equal(compose('port','ingress','8080'),'127.0.0.1:45420');
  assert.equal(compose('port','ingress','8081'),'127.0.0.1:45421');
}
function prepareControl(bank){
  const input=createInterface({input:process.stdin});
  let start=false,stop=false,timedOut=false,canArm=false,armRequested=false;
  const halt=()=>{stop=true;};
  const signals=['SIGINT','SIGTERM'];
  for(const signal of signals)process.on(signal,halt);
  input.on('line',line=>{if(line==='start')start=true;else if(line==='stop')halt();else if(line==='arm'&&canArm)armRequested=true;});
  input.on('close',halt);
  const deadline=performance.now()+prepareMinutes*60*1000;
  const timer=setTimeout(()=>{timedOut=true;halt();},prepareMinutes*60*1000);
  return {get start(){return start;},get stop(){return stop;},get timedOut(){return timedOut;},
    remaining:()=>Math.floor(deadline-performance.now()),enableArm:()=>{canArm=bank?.deviceCanArm===true;},
    takeArm:()=>{const value=armRequested;armRequested=false;return value;},close(){
    clearTimeout(timer);input.close();process.stdin.pause();for(const signal of signals)process.removeListener(signal,halt);
  }};
}
async function soleAndroidSession(pg,userId){
  const {rows}=await pg.query(`select id from app_private.auth_sessions
    where user_id=$1 and client_channel='android' and device_id is not null
    and revoked_at is null and revocation_pending_at is null
    and absolute_expires_at>clock_timestamp() and access_token_expires_at>clock_timestamp()`,[userId]);
  assert.equal(rows.length,1);
  return rows[0].id;
}
async function deviceBridge(pg,email,password,id,control,assertEmpty,assertHosts,bankHold,deviceMode){
  console.log('READY: mobile-only temporary server; collection disabled. Send start or stop.');
  while(!control.start&&!control.stop)await delay(250);
  if(control.stop){assert.ok(!control.timedOut);return false;}
  stage='device bridge';
  assertHosts();
  const bridgePath=fileURLToPath(new URL('prepare-device.cjs',base));
  assert.ok(existsSync(bridgePath));
  const bridge=spawn(process.execPath,[bridgePath,deviceMode],
    {cwd:repoPath(''),env:hostEnv,stdio:['pipe','pipe','pipe'],windowsHide:true});
  let failed=false,setup=false,exitCode;
  bridge.on('error',()=>{failed=true;});
  bridge.stdin.on('error',()=>{failed=true;});
  const exited=new Promise(resolve=>bridge.once('close',code=>{exitCode=code;resolve();}));
  const lines=createInterface({input:bridge.stdout});
  lines.on('line',line=>{if(line==='DEVICE_SETUP_OK'&&!setup)setup=true;else failed=true;});
  const notices=createInterface({input:bridge.stderr});
  notices.on('line',line=>{
    if(/^(DEVICE_FORWARD_CLEANUP_NOT_CONFIRMED|DEVICE_PREPARE_STOPPED (INPUT|PREFLIGHT|OLD_SESSION|LOGIN_FORM|ENTER_EMAIL|ENTER_PASSWORD|LOGIN_SUBMIT|OPEN_LEDGER|EMPTY_LEDGER|KEEP_OPEN))$/u.test(line)) console.error(line);
  });
  try {
    bridge.stdin.write(JSON.stringify({email,password})+'\n');
    while(!setup&&!control.stop&&!failed&&exitCode===undefined)await delay(250);
    if(!setup&&control.stop){assert.ok(!control.timedOut);return false;}
    assert.ok(setup&&!failed&&exitCode===undefined);
    const pinnedSession=await soleAndroidSession(pg,id);
    await assertEmpty();
    console.log('DEVICE_SETUP_OK: dedicated Android session; empty ledger; collection disabled.');
    const bridgeClosed=()=>failed||exitCode!==undefined;
    if(bankHold)await bankHold(bridgeClosed,pinnedSession);
    else while(!control.stop&&!bridgeClosed())await delay(250);
    assert.ok(control.stop&&!failed&&exitCode===undefined);
    if(!bankHold)await assertEmpty();
    return true;
  } finally {
    if(bridge.pid&&exitCode===undefined){
      bridge.stdin.end('stop\n');
      await Promise.race([exited,delay(15_000,undefined,{ref:false})]);
      if(exitCode===undefined){bridge.kill();await Promise.race([exited,delay(3000,undefined,{ref:false})]);}
    }
    lines.close();
    notices.close();
    if(exitCode!==0)stage='device mapping cleanup not confirmed';
    assert.equal(exitCode,0);
  }
}
function appPreflight(){
  // Next loads recognized dotenv files; only explicitly overridden names may exist.
  const overridden=new Set(['AUTH_ADAPTER_MODE','SUPABASE_URL','SUPABASE_ANON_KEY']);
  for(const app of ['apps/web/','apps/api/']) {
    for(const name of ['.env','.env.local','.env.production','.env.production.local']) {
      const file=repoPath(app+name);
      if(existsSync(file)) assert.ok(Object.keys(parseEnv(readFileSync(file,'utf8'))).every(k=>overridden.has(k)));
    }
  }
  for(const file of ['apps/api/dist/main.js','apps/web/.next/BUILD_ID','apps/web/certificates/localhost.pem','apps/web/certificates/localhost-key.pem']) assert.ok(existsSync(repoPath(file)));
  const local=process.env.LOCALAPPDATA;
  assert.ok(local && isAbsolute(local));
  const ca=readFileSync(join(local,'mkcert','rootCA.pem'));
  const rootCa=new X509Certificate(ca),leaf=new X509Certificate(readFileSync(repoPath('apps/web/certificates/localhost.pem')));
  assert.ok(rootCa.ca && leaf.checkHost('localhost') && leaf.verify(rootCa.publicKey));
  return ca;
}
function mobileRequest(ca,path,method='GET',body,token){
  return new Promise((resolve,reject)=>{
    const payload=body===undefined?undefined:JSON.stringify(body);
    const req=request(smokeOrigin+path,{ca,family:4,method,signal:AbortSignal.timeout(5000),headers:{
      accept:'application/json',...(path==='/api/native/profile'?{'x-account-book-profile':'2'}:{}),
      ...(payload===undefined?{}:{'content-type':'application/json','content-length':Buffer.byteLength(payload)}),
      ...(token?{authorization:`Bearer ${token}`}:{})}},res=>{
      let text='';res.setEncoding('utf8');res.on('error',reject);res.on('data',chunk=>{
        text+=chunk;if(text.length>1_048_576)req.destroy(Error());
      });res.on('end',()=>resolve({status:res.statusCode,json:()=>JSON.parse(text)}));
    });
    req.on('error',reject).end(payload);
  });
}
async function mobileSmoke(pg,email,password,id,ca,control,bank){
  const children=[];
  const launch=(args,dir,vars,ipc=false)=>{
    const child=spawn(process.execPath,args,{cwd:repoPath(dir),env:{...hostEnv,NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1',...vars},stdio:ipc?['ignore','ignore','ignore','ipc']:'ignore',windowsHide:true});
    child.on('error',()=>{});children.push(child);return child;
  };
  const ready=async (child,probe)=>{
    const deadline=Date.now()+12000;
    while(Date.now()<deadline){
      assert.ok(child.pid && child.exitCode===null && child.signalCode===null);
      if(await probe().catch(()=>false))return;
      await delay(400);
    }
    throw Error();
  };
  const stopChild=async child=>{
    if(child.exitCode!==null||child.signalCode!==null||!child.pid)return;
    const exit=new Promise(resolve=>child.once('exit',resolve));
    child.kill();
    await Promise.race([exit,delay(3000,undefined,{ref:false})]);
    assert.ok(child.exitCode!==null||child.signalCode!==null);
  };
  const counts=async()=> (await pg.query('select (select count(*)::int from finance.transaction_history) as entries,(select count(*)::int from finance.notification_receipts) as receipts,(select count(*)::int from kb_pilot.window_state) as armed')).rows[0];
  const empty={entries:0,receipts:0,armed:0};
  const assertEmpty=async()=>{
    assert.deepEqual(await counts(),empty);
    if(control||bank){
      const {rows:[state]}=await pg.query(`select
        (select count(*)::int from app_private.collector_state where active_session_id is not null) as active,
        (select count(*)::int from app_private.notification_consent where accepted_at is not null and withdrawn_at is null) as prior_consents`);
      assert.deepEqual(state,{active:0,prior_consents:0});
    }
  };
  const apiPassword=secret(),bffPassword=secret();
  const {publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'P-256'});
  const encode=(key,type)=>key.export({format:'der',type}).toString('base64url');
  const pgUrl=(role,pw)=>`postgresql://${role}:${pw}@127.0.0.1:45421/${db}?sslmode=disable`;
  const send=(...args)=>mobileRequest(ca,...args);
  const setStage=value=>{stage=value;};
  let armed;
  try {
    stage='mobile smoke API';
    await assertEmpty();
    await pg.query(`alter role app_api login password '${apiPassword}'; alter role app_session_bff login password '${bffPassword}';`);
    const startApi=live=>launch(['dist/main.js'],'apps/api/',{API_HOST:'127.0.0.1',API_PORT:'45422',API_DATABASE_URL:pgUrl('app_api',apiPassword),
      BFF_AUTH_DISABLED:'false',BFF_JWT_ACCEPTED_KIDS:'["kb-smoke"]',BFF_JWT_PUBLIC_KEYS:JSON.stringify({'kb-smoke':encode(publicKey,'spki')}),...live});
    const apiReady=child=>ready(child,async()=> (await fetch(apiOrigin+'/health',{redirect:'error',signal:AbortSignal.timeout(800)})).ok);
    let api=startApi();
    await apiReady(api);
    stage='mobile smoke BFF';
    const pilotRoutes=Boolean(bank&&(!control||bank.deviceCanArm));
    const bff=launch([fileURLToPath(new URL('mobile-smoke-bff.cjs',base))],'apps/web/',{DATABASE_URL:pgUrl('app_session_bff',bffPassword),
      API_INTERNAL_URL:apiOrigin,APP_ORIGIN:smokeOrigin,AUTH_ADAPTER_MODE:'supabase',AUTH_ENABLED_PROVIDERS:'[]',SUPABASE_URL:'http://127.0.0.1:45420',
      SUPABASE_ANON_KEY:authToken('anon'),AUTH_TOKEN_KEY:randomBytes(32).toString('base64url'),AUTH_TOKEN_KEY_ID:'kb-smoke',
      AUTH_CSRF_HMAC_KEY:randomBytes(32).toString('base64url'),BFF_JWT_KEY_ID:'kb-smoke',BFF_JWT_PRIVATE_KEY:encode(privateKey,'pkcs8'),
      ...(control||bank?{KB_PREPARE_LEDGER_READS:'1'}:{}),...(pilotRoutes?{KB_BANK_PILOT_ROUTES:'1'}:{})},true);
    let listening=false;bff.on('message',value=>{if(value==='listening')listening=true;});
    stage='mobile smoke BFF HTTPS availability';
    await ready(bff,async()=>listening && (await send('/api/native/auth/entry/availability')).status===200);
    stage='mobile smoke BFF blocked routes';
    await assertPilotIsolated(send);
    if(!pilotRoutes){
      assert.equal((await send('/api/native/notification-transactions/pilot','POST',{})).status,404);
      assert.equal((await send('/api/native/notification-transactions','POST',{})).status,404);
      assert.equal((await send('/api/native/collector/consent','PATCH',{})).status,404);
    }
    const assertHosts=()=>assertOwnListeners(api,bff);
    stage='mobile smoke listener ownership';
    if(control||bank)assertHosts();
    const arm=async (limit,pinnedSession)=>{
      assert.ok(bank&&!armed);
      armed=await armBank(pg,id,pinnedSession,limit,bank.sourceApp);
      return armed;
    };
    const activate=async status=>{
      assert.ok(bank&&armed===status&&status.ends_at.getTime()>Date.now());
      assertHosts();
      await stopChild(api);
      await freePort(45422);
      api=startApi({NODE_ENV:'development',NOTIFICATION_INGESTION_MODE:'live-pilot',NOTIFICATION_PILOT_SOURCE:bank.sourceApp,
        NOTIFICATION_PILOT_USER_ID:id,NOTIFICATION_PILOT_SESSION_ID:status.session_id,NOTIFICATION_PILOT_UNTIL:status.ends_at.toISOString()});
      await apiReady(api);
      assertHosts();
    };
    stage='mobile smoke password and empty ledger';
    const deviceId=randomUUID();
    const login=await send('/api/native/auth/sign-in','POST',{email,password,deviceId});
    assert.equal(login.status,200);
    const {sessionToken,session}=login.json();
    assert.ok(typeof sessionToken==='string' && session?.authenticated===true && session.userId===id && session.deviceId===deviceId);
    try {
      const ledger=await send('/api/native/transactions?limit=50','GET',undefined,sessionToken);
      assert.equal(ledger.status,200);
      assert.deepEqual(ledger.json(),{items:[],nextCursor:null});
      await assertEmpty();
      if(control||bank){
        const profile=await send('/api/native/profile','GET',undefined,sessionToken);
        assert.equal(profile.status,200);
        const {residenceCountry,residenceRequired,ledgerTimeZone,nativeSignupProfileEligible}=profile.json();
        assert.ok(residenceCountry==='KR'&&residenceRequired===false&&ledgerTimeZone==='Asia/Seoul'&&!nativeSignupProfileEligible);
        for(const path of ['accounts','categories','ledger-summary?groupBy=none'])
          assert.equal((await send(`/api/native/${path}`,'GET',undefined,sessionToken)).status,200);
      }
      if(bank&&!control){
        const withOtherSession=async test=>{
          const second=await send('/api/native/auth/sign-in','POST',{email,password,deviceId:randomUUID()});
          assert.equal(second.status,200);
          const token=second.json().sessionToken;
          assert.ok(typeof token==='string'&&token!==sessionToken);
          try{await test();}
          finally{assert.equal((await send('/api/native/auth/sign-out','POST',{},token)).status,200);}
        };
        await smokeBank({pg,userId:id,sessionId:await soleAndroidSession(pg,id),arm,activate,send,token:sessionToken,withOtherSession,bank,step:setStage});
      }
    } finally {
      assert.equal((await send('/api/native/auth/sign-out','POST',{},sessionToken)).status,200);
    }
    const bankHold=bank&&control?async (bridgeClosed,pinnedSession)=>{
      control.enableArm();
      console.log(bank.deviceCanArm
        ?`${bank.label}_PREPARED: consent and representative device are manual. Keep OS notification access off until the separate user-approved start.`
        :`${bank.label}_PREPARED: login and ledger only. Installed APK has no matching start option; real collection is blocked.`);
      while(!control.stop&&!bridgeClosed()&&!armed){
        if(control.takeArm()){
          stage=`${bank.label} operator arm`;
          const limit=Math.min(600_000,control.remaining());
          if(limit<5000)break;
          if(!(await arm(limit,pinnedSession))){console.log(`${bank.label}_NOT_ARMED: authority or empty fixture requirement not met.`);continue;}
          if(control.stop||bridgeClosed())break;
          await activate(armed);
          await assertPilotIsolated(send);
          console.log(`${bank.label}_READY: still not running. Start is a separate explicit action in the mobile app.`);
        }
        await delay(250);
      }
      let closed=false;
      while(!control.stop&&!bridgeClosed()){
        stage=`${bank.label} operator watchdog`;
        if(armed&&!closed){
          const observed=await observeBank(pg,id,armed,bank.sourceApp);
          if(observed.closed){closed=true;console.log(`${bank.label}_CLOSED: receipt count ${observed.receipts}${observed.receipts===1?'; mobile display not verified.':'.'}`);}
        }
        await delay(500);
      }
    }:undefined;
    const boundedBankHold=bankHold?async (bridgeClosed,pinnedSession)=>{
      try{await bankHold(bridgeClosed,pinnedSession);}
      finally{await closeBank(pg,id,armed,bank.sourceApp);}
    }:undefined;
    if(control)return await deviceBridge(pg,email,password,id,control,assertEmpty,assertHosts,boundedBankHold,bank?.label??'LEDGER');
  } finally {
    try{if(bank)await closeBank(pg,id,armed,bank.sourceApp);}
    finally{
      await Promise.all(children.map(stopChild));
      await Promise.all([freePort(3420),freePort(45422)]);
    }
  }
}
async function run(){
  const mode=process.argv[2],bank=bankPilotMode(mode);
  const prepare=mode==='--prepare-mobile'||bank?.prepare===true,smoke=mode==='--smoke-mobile',mobile=prepare||smoke||Boolean(bank);
  if(!mobile&&!['--check','--rehearse'].includes(mode)||process.argv.length!==3)throw Error();
  invoke(['compose','version','--short']);if(invoke(['info','--format','{{.OSType}}'])!=='linux')throw Error();
  compose('config','--quiet');
  if(process.argv[2]==='--check'){console.log('PASS: local Linux engine and isolated Compose configuration.');return;}
  let ca;
  if(mobile){stage='mobile preflight';ca=appPreflight();await Promise.all([3420,45420,45421,45422].map(freePort));}
  if(prepare)assert.equal(process.platform,'win32');
  const filter='label=com.docker.compose.project='+project;
  const resources=()=>[invoke(['ps','-aq','--filter',filter]),invoke(['network','ls','-q','--filter',filter]),invoke(['volume','ls','-q','--filter',filter])];
  assert.ok(resources().every(x=>!x));stage='containers';owned=true;
  const control=prepare?prepareControl(bank):undefined;
  let verified=false;
  try{
    compose('up','-d',...(mobile?['--pull','never']:[]));
    stage='auth health';let up=false;
    for(let n=0;n<40&&!up;n++){
      try{up=(await call('/health','GET')).ok;}catch{ /* the owned Auth service is still starting */ }
      if(!up)await delay(1000);
    }
    assert.ok(up);
    // The relay closes idle connections. Keep no client checked out during BFF startup.
    stage='isolated schema';const pg=new Pool({host:'127.0.0.1',port:45421,database:db,user:'postgres',password:env.TRIAL_OWNER_SECRET,connectionTimeoutMillis:3000,query_timeout:20000,idleTimeoutMillis:1000,max:1});
    pg.on('error',()=>{});
    try{
      const {rows:[identity]}=await pg.query('select current_database() as db,host(inet_server_addr()) as host');
      assert.ok(identity.db===db && identity.host==='127.0.0.1');
      const path=new URL('../../../supabase/migrations/',base);
      for(const file of readdirSync(path).filter(name=>/^\d+_[a-z_0-9]+\.sql$/.test(name)).sort())await pg.query(readFileSync(new URL(file,path),'utf8'));
      await pg.query(readFileSync(new URL('../window.sql',base),'utf8'));
      stage='fresh account';const email='rehearsal-'+trial+'@example.test',password=secret();
      assert.ok(!(await call('/signup','POST',{email,password})).ok);
      const create=await call('/admin/users','POST',{email,password,email_confirm:true},authToken());assert.ok(create.ok);
      const {id}=await create.json();assert.match(id,/^[a-f\d-]{36}$/i);
      assert.ok(!(await call('/token?grant_type=password','POST',{email,password:secret()})).ok);
      const login=await call('/token?grant_type=password','POST',{email,password});assert.ok(login.ok);
      const {access_token:token}=await login.json();assert.ok(token && (await call('/user','GET',undefined,token)).ok);
      const {rows:[counts]}=await pg.query('select (select count(*)::int from finance.notification_receipts) as receipts,(select count(*)::int from kb_pilot.window_state) as armed');
      assert.deepEqual(counts,{receipts:0,armed:0});
      assert.ok((await call('/logout','POST',undefined,token)).ok);
      try{
        if(prepare||bank){
          assert.equal((await pg.query('update "user".users set residence_country=$2 where user_id=$1',[id,'KR'])).rowCount,1);
          await pg.query('insert into "user".ledger_time_history(user_id,time_zone) values($1,$2)',[id,'Asia/Seoul']);
        }
        if(mobile)verified=await mobileSmoke(pg,email,password,id,ca,control,bank);
      }finally{
        if(bank)await removeBankFixture(pg,db,id,bank.sourceApp);
        else if(prepare)await pg.query('delete from app_private.auth_sessions where user_id=$1',[id]);
        assert.ok((await call('/admin/users/'+id,'DELETE',undefined,authToken())).ok);
        assert.equal((await pg.query('select count(*)::int as n from auth.users where id=$1',[id])).rows[0].n,0);
      }
    }finally{await pg.end();}
  }finally{
    try{if(owned){compose('down','--volumes');assert.ok(resources().every(x=>!x));}}
    finally{control?.close();}
  }
  if(prepare&&bank)console.log(verified?`STOPPED: ${bank.label} trial server closed; scoped removal.`:'STOPPED: no verified device session; scoped removal.');
  else if(bank){
    const outcome=bank.scenario==='expiry'?'expiry, zero receipts':bank.scenario==='stop'?'explicit close, zero receipts, no restart':'concurrent receipt count 1, closed, GET-only recovery';
    console.log(`PASS: ${bank.label} synthetic ${outcome}, scoped removal.`);
  }
  else if(prepare)console.log(verified?'PASS: dedicated Android session and empty ledger, no active trial, scoped removal.':'STOPPED: no verified device session; scoped removal.');
  else if(smoke)console.log('PASS: mobile BFF password sign-in, empty ledger, no active trial, scoped removal.');
  else console.log('PASS: local auth, password verification, fresh ledger schema, zero real receipts, scoped removal.');
}
run().catch(()=>{console.error('NOT READY: '+stage+'. Verify scoped cleanup before retrying.');process.exitCode=1;});
