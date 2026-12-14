// Disposable SQL verification only; never attaches to any existing database.
import {execFileSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const bin=resolve(process.argv[2]??'');
const temp=realpathSync(tmpdir()), dir=realpathSync(mkdtempSync(join(temp,'account-book-window-')));
const data=join(dir,'pg'), db='account_book_kbpilot_'+randomBytes(8).toString('hex');
const host='127.0.0.1', user=randomUUID(), other=randomUUID(), session=randomUUID();
const sock=createServer();await new Promise((ok,fail)=>sock.once('error',fail).listen(0,host,ok));
const port=String(sock.address().port);await new Promise(ok=>sock.close(ok));
const env={...process.env,PGPASSWORD:randomBytes(32).toString('hex'),PGCLIENTENCODING:'UTF8',PGCONNECT_TIMEOUT:'3'};
for(const k of ['PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGSYSCONFDIR','PGHOSTADDR','PGDATABASE','PGPASSFILE']) delete env[k];
const run=(name,args,input)=>execFileSync(join(bin,name+(process.platform==='win32'?'.exe':'')),args,
  {input,encoding:'utf8',env,windowsHide:true,stdio:name==='pg_ctl'?'ignore':['pipe','pipe','pipe']});
const sql=(database,query)=>run('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-h',host,'-p',port,'-U','postgres','-d',database],query).trim();
const sqlState=code=>error=>String(error.stderr).includes(`${code}:`);
function removeOwnedFixture() {
  const target=realpathSync(dir);
  assert.ok(dirname(target)===temp && basename(target).startsWith('account-book-window-'),'Unexpected cleanup target');
  rmSync(target,{recursive:true,force:true});
}
let started=false;
try {
  const pw=join(dir,'bootstrap.pw');writeFileSync(pw,env.PGPASSWORD+'\n',{flag:'wx',mode:0o600});
  try { run('initdb',['-D',data,'-U','postgres','--pwfile='+pw,'--auth=scram-sha-256','--encoding=UTF8','--locale=C']); }
  finally { rmSync(pw,{force:true}); }
  run('pg_ctl',['start','-D',data,'-l',join(dir,'postgres.log'),'-o',`-h 127.0.0.1 -p ${port}`,'-w']); started=true;
  sql('postgres',`create database ${db}; create role app_api nologin;`);
  const ddl=readFileSync(new URL('./window.sql',import.meta.url),'utf8');
  assert.throws(()=>sql('postgres',ddl));sql(db,ddl);
  const insert=source=>sql(db,`insert into kb_pilot.window_state(user_id,session_id,ends_at,source_app) values('${user}','${session}',clock_timestamp()+interval '9 minutes','${source}') returning source_app;`);
  for(const source of ['com.kakaobank.channel','viva.republica.toss']) {
    assert.equal(insert(source),source);
    sql(db,`delete from kb_pilot.window_state where user_id='${user}';`);
  }
  for(const source of ['com.kakao.talk','com.android.shell','com.google.android.apps.messaging']) {
    assert.throws(()=>insert(source),sqlState('23514'));
  }
  assert.throws(()=>sql(db,`insert into kb_pilot.window_state(user_id,session_id,ends_at) values('${user}','${session}',clock_timestamp()+interval '9 minutes');`),sqlState('23502'));
  assert.equal(insert('com.kbstar.kbbank'),'com.kbstar.kbbank');
  const as=(id,q)=>sql(db,`begin;set local role app_api;set local app.user_id='${id}';${q};commit;`);
  assert.equal(as(other,"select count(*) from kb_pilot.window_state"),'0');
  assert.throws(()=>as(user,"update kb_pilot.window_state set source_app='com.kakaobank.channel'"),sqlState('42501'));
  assert.equal(as(user,"select source_app from kb_pilot.window_state"),'com.kbstar.kbbank');
  const remaining=Number(as(user,"update kb_pilot.window_state set state='running' where state='ready' returning floor(extract(epoch from ends_at-clock_timestamp())*1000)::int"));
  assert.ok(remaining>0 && remaining<=540000);
  assert.equal(as(user,"select state from kb_pilot.window_state where ends_at>clock_timestamp() for update"),'running');
  assert.equal(as(user,"update kb_pilot.window_state set state='closed' returning state"),'closed');
  assert.equal(as(user,"update kb_pilot.window_state set state='running' returning state"),'');
  assert.throws(()=>as(user,"update kb_pilot.window_state set ends_at=now()+interval '1 year'"));
  console.log('PASS: wrong database, other user, explicit bank source, unsupported sources, immutable source, start, locked admission, persistent close, no reopen/extension.');
} finally {
  if(started)run('pg_ctl',['stop','-D',data,'-m','fast','-w']);
  removeOwnedFixture();
}
