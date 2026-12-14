import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const banks={
  kakao:{sourceApp:'com.kakaobank.channel',parserVersion:'kakao-v1',label:'KAKAO',deviceCanArm:true},
  toss:{sourceApp:'viva.republica.toss',parserVersion:'toss-v1',label:'TOSS',deviceCanArm:true},
  // The device bridge admits only the verified three-bank APK for this mode.
  kb:{sourceApp:'com.kbstar.kbbank',parserVersion:'kb-v1',label:'KB',deviceCanArm:true},
};
export function bankPilotMode(mode){
  const match=typeof mode==='string' && /^--(prepare|smoke)-(kakao|toss|kb)-pilot(?:-(expiry|stop))?$/u.exec(mode);
  if(!match || match[0]!==mode)return;
  const [,action,bank,variant]=match;
  const prepare=action==='prepare';
  if(prepare&&variant)return;
  return {...banks[bank],prepare,scenario:prepare?null:variant??'first-receipt'};
}
const notice='notification-background-v4';
const pilotPath='/api/native/notification-transactions/pilot';
const receiptPath='/api/native/notification-transactions';
const collector='/api/native/collector';

// Do not accept identifiers from the operator. Resolve the sole current native session
// and the consent and representative-device versions from this disposable DB.
const authority=`with active as materialized (
  select id,user_id,device_id from app_private.auth_sessions
  where client_channel='android' and device_id is not null
    and revoked_at is null and revocation_pending_at is null
    and access_token_expires_at>clock_timestamp() and absolute_expires_at>clock_timestamp()
) select a.id as session_id,c.version as collector_version,n.version as consent_version
  from active a join app_private.collector_state c on c.user_id=a.user_id and c.active_session_id=a.id
  join app_private.notification_consent n on n.user_id=a.user_id and n.device_id=a.device_id
  where a.user_id=$1 and (select count(*) from active)=1 and c.version>0 and n.version>0
    and n.notice_version=$2 and n.accepted_at is not null and n.withdrawn_at is null`;

export async function armBank(pg,userId,sessionId,limitMs,sourceApp){
  assert.ok(Number.isInteger(limitMs) && limitMs>0 && limitMs<=600_000);
  const {rows}=await pg.query(`with match as (${authority}), timing as (select clock_timestamp() as armed)
    insert into kb_pilot.window_state(user_id,session_id,source_app,armed_at,ends_at)
    select $1,match.session_id,$3,timing.armed,timing.armed+$4::int*interval '1 millisecond'
    from match cross join timing
    where match.session_id=$5 and not exists (select 1 from kb_pilot.window_state)
      and not exists (select 1 from finance.notification_receipts)
      and not exists (select 1 from finance.transaction_history)
    returning session_id,ends_at`,[userId,notice,sourceApp,limitMs,sessionId]);
  assert.ok(rows.length<=1);
  return rows[0];
}

export async function closeBank(pg,userId,arm,sourceApp){
  if(!arm)return;
  const result=await pg.query(`update kb_pilot.window_state set state='closed'
    where user_id=$1 and session_id=$2 and source_app=$3 returning state`,[userId,arm.session_id,sourceApp]);
  assert.equal(result.rowCount,1);
  assert.equal(result.rows[0]?.state,'closed');
}

export async function removeBankFixture(pg,database,userId,sourceApp){
  // Auth refuses to delete the account while its receipt and ledger FKs remain.
  // This is only after this run's API/BFF have exited, never against another DB.
  const client=await pg.connect();
  try{
    await client.query('begin');
    const {rows:[owner]}=await client.query(`select current_database() as db,host(inet_server_addr()) as host,
      (select count(*)::int from auth.users) as users,
      exists(select 1 from auth.users where id=$1) as owned,
      not exists(select 1 from kb_pilot.window_state where user_id<>$1 or state<>'closed' or source_app<>$2) as closed,
      (select count(*)::int from finance.notification_receipts) as receipts,
      (select count(*)::int from finance.transaction_history) as entries,
      not exists(select 1 from finance.notification_receipts r where r.user_id<>$1 or r.source_app<>$2 or
        not exists(select 1 from kb_pilot.window_state w where w.user_id=r.user_id and w.session_id=r.collector_session
          and w.source_app=r.source_app and w.state='closed')) as owned_receipts,
      not exists(select 1 from finance.transaction_history t where t.user_id<>$1 or
        not exists(select 1 from finance.notification_receipts r where r.user_id=t.user_id and r.transaction_id=t.id)) as owned_entries`,[userId,sourceApp]);
    assert.ok(/^account_book_kbpilot_[a-f\d]{16}$/u.test(database)&&owner.db===database&&owner.host==='127.0.0.1');
    assert.ok(owner.users===1&&owner.owned&&owner.closed&&owner.receipts<=1&&owner.entries<=1&&owner.owned_receipts&&owner.owned_entries);
    await client.query('delete from finance.notification_review_candidates where user_id=$1',[userId]);
    await client.query('delete from finance.notification_receipts where user_id=$1',[userId]);
    await client.query('delete from finance.transaction_history where user_id=$1',[userId]);
    await client.query('delete from app_private.auth_sessions where user_id=$1',[userId]);
    await client.query('commit');
  }catch(error){await client.query('rollback').catch(()=>{});throw error;}
  finally{client.release();}
}

async function state(pg,userId,arm,sourceApp){
  const {rows:[result]}=await pg.query(`with match as (${authority})
    select w.state,w.ends_at<=clock_timestamp() as expired,
      exists(select 1 from match where match.session_id=w.session_id) as authorized,
      (select count(*)::int from finance.notification_receipts where user_id=$1) as receipts,
      (select count(*)::int from finance.notification_receipts r join finance.transaction_history t
       on t.user_id=r.user_id and t.id=r.transaction_id and t.deleted_at is null
       where r.user_id=$1 and r.collector_session=$3 and r.source_app=$4 and r.status='stored') as stored,
      (select count(*)::int from finance.transaction_history where user_id=$1) as entries
    from kb_pilot.window_state w where w.user_id=$1 and w.session_id=$3 and w.source_app=$4`,
    [userId,notice,arm.session_id,sourceApp]);
  assert.ok(result&&result.receipts<=1&&result.entries<=1);
  return result;
}

export async function observeBank(pg,userId,arm,sourceApp){
  const current=await state(pg,userId,arm,sourceApp);
  // A first receipt must already have closed the row in its own API transaction.
  if(current.receipts!==0)assert.equal(current.state,'closed');
  if(current.state!=='closed'&&(current.expired||!current.authorized))await closeBank(pg,userId,arm,sourceApp);
  return {closed:current.state==='closed'||current.expired||!current.authorized,receipts:current.receipts};
}

export async function assertPilotIsolated(send){
  assert.equal((await send('/app')).status,404);
  assert.equal((await send('/api/transactions')).status,404);
  assert.equal((await send('/api/native/transactions','POST',{})).status,404);
  assert.equal((await send('/api/native/notification-transactions/not-an-event')).status,404);
  assert.equal((await send('/api/native/notification-transactions/pilot','PATCH',{})).status,404);
}

// HTTP-only synthetic fixtures. No device, notification text, real transaction, or USB.
export async function smokeBank({pg,userId,sessionId,arm,activate,send,token,withOtherSession,bank,step}){
  const {sourceApp,parserVersion,label,scenario}=bank;
  const expire=scenario==='expiry',stopEarly=scenario==='stop';
  const otherBanks=Object.values(banks)
    .filter(other=>other.sourceApp!==sourceApp);
  const windowState=window=>state(pg,userId,window,sourceApp);
  const stage=name=>step(`${label} synthetic ${name}`);
  const call=(path,method='GET',body)=>send(path,method,body,token);
  const expect=async(status,path,method,body)=>{
    const result=await call(path,method,body);
    if(result.status!==status)stage(`expected HTTP ${status}; got HTTP ${result.status}`);
    assert.equal(result.status,status);
    return result.json();
  };
  const deletePilot=async()=>{
    stage('HTTP DELETE');
    const body=await expect(200,pilotPath,'DELETE',{});
    assert.deepEqual(body,{closed:true});
  };
  stage('authority');
  assert.equal((await call(pilotPath,'POST',{sourceApp})).status,503);
  assert.equal(await arm(30_000,sessionId),undefined);
  const initialConsent=await expect(200,collector+'/consent');
  assert.equal(initialConsent.state,'not_granted');
  const consent=await expect(200,collector+'/consent','PATCH',{
    action:'accept',expectedVersion:initialConsent.version,noticeVersion:notice,
  });
  assert.equal(consent.state,'granted');
  assert.equal(await arm(30_000,sessionId),undefined);
  const initialCollector=await expect(200,collector);
  const lease=await expect(200,collector,'PATCH',{action:'activate',expectedVersion:initialCollector.version,replaceExisting:false});
  assert.equal(lease.state,'active_here');
  assert.equal(await arm(30_000,randomUUID()),undefined);
  await withOtherSession(async()=>{assert.equal(await arm(30_000,sessionId),undefined);});
  stage('fixed-source start');
  await assert.rejects(()=>arm(600_001,sessionId));
  const limit=expire?10_000:600_000;
  const window=await arm(limit,sessionId);
  assert.ok(window);
  await activate(window);
  await assertPilotIsolated(send);
  assert.equal((await call(pilotPath)).status,503);
  for(const other of otherBanks)assert.equal((await call(pilotPath,'POST',{sourceApp:other.sourceApp})).status,503);
  const started=await expect(201,pilotPath,'POST',{sourceApp});
  assert.ok(started.eligible===true&&started.sourceApp===sourceApp&&started.remainingMs>0&&started.remainingMs<=limit);
  assert.deepEqual(await expect(200,pilotPath),{eligible:true,sourceApp});
  assert.equal((await call(pilotPath,'POST',{sourceApp})).status,503);
  const fixture=(source={sourceApp,parserVersion})=>({
    eventId:randomUUID(),collectorVersion:lease.version,consentVersion:consent.version,...source,
    type:'income',amountKrw:1,counterpartyName:null,receivedAt:new Date().toISOString(),
  });
  for(const other of otherBanks){
    const wrong=fixture({sourceApp:other.sourceApp,parserVersion:other.parserVersion});
    assert.equal((await call(receiptPath,'POST',wrong)).status,503);
  }
  assert.equal((await call(receiptPath,'POST',fixture({sourceApp,parserVersion:otherBanks[0].parserVersion}))).status,503);
  if(stopEarly){
    await deletePilot();
    stage('verify explicit stop');
    assert.equal((await call(pilotPath)).status,503);
    assert.equal((await call(receiptPath,'POST',fixture())).status,503);
    assert.equal((await call(pilotPath,'POST',{sourceApp})).status,503);
    const closed=await windowState(window);
    assert.ok(closed.state==='closed'&&closed.receipts===0&&closed.entries===0);
    return;
  }
  if(expire){
    stage('expiry');
    await delay(Math.max(0,window.ends_at.getTime()-Date.now())+150);
    const elapsed=await windowState(window);
    assert.ok(elapsed.state==='running'&&elapsed.expired);
    assert.equal((await call(pilotPath)).status,503);
    assert.equal((await call(receiptPath,'POST',fixture())).status,503);
    assert.deepEqual(await observeBank(pg,userId,window,sourceApp),{closed:true,receipts:0});
    assert.equal((await windowState(window)).entries,0);
    assert.equal((await call(pilotPath,'POST',{sourceApp})).status,503);
    return;
  }
  stage('parallel receipt');
  const events=[fixture(),fixture()];
  const outcomes=await Promise.all(events.map(body=>call(receiptPath,'POST',body)));
  const statuses=outcomes.map(result=>result.status).sort();
  const codes=outcomes.filter(result=>result.status!==201&&result.status!==503).map(result=>{
    const body=result.json();
    const code=body?.error?.code??body?.code;
    return typeof code==='string'&&/^[A-Z][A-Z_]{2,64}$/u.test(code)?code:'UNCLASSIFIED';
  });
  stage(`parallel receipt HTTP ${statuses.join('/')}${codes.length?` (${codes.join('/')})`:''}`);
  assert.deepEqual(statuses,[201,503]);
  const stored=outcomes.findIndex(result=>result.status===201);
  const accepted=outcomes[stored].json(),eventId=events[stored].eventId;
  assert.equal(accepted.eventId,eventId);
  stage('receipt and ledger persistence');
  const saved=await windowState(window);
  assert.ok(saved.state==='closed'&&saved.receipts===1&&saved.entries===1&&saved.stored===1);
  assert.deepEqual(await expect(200,`${receiptPath}/${eventId}`),accepted);
  const ledger=await expect(200,'/api/native/transactions?limit=50');
  assert.ok(ledger.items.length===1&&ledger.items[0]?.id===accepted.transactionId&&ledger.nextCursor===null);
  for(const [operation,request] of [["same receipt POST",()=>call(receiptPath,'POST',events[stored])],
    ["new receipt POST",()=>call(receiptPath,'POST',fixture())],["closed eligibility GET",()=>call(pilotPath)]]){
    stage(operation);
    const result=await request();
    if(result.status!==503)stage(`${operation} HTTP ${result.status}`);
    assert.equal(result.status,503);
  }
  await deletePilot();
  stage('final receipt count');
  assert.equal((await windowState(window)).receipts,1);
}
