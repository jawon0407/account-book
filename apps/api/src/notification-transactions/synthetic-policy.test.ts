import { describe, expect, it, vi } from "vitest";
import type { FastifyRequest } from "fastify";
import { NotificationTransactionsController } from "./notification-transactions.controller.js";
import * as policy from "./synthetic-policy.js";

describe("development-only notification storage", () => {
  const user = "11111111-1111-4111-8111-111111111111";
  it.each([
    {},
    {
      NODE_ENV: "production",
      NOTIFICATION_INGESTION_MODE: "synthetic",
      NOTIFICATION_TEST_USER_ID: user,
    },
    { NODE_ENV: "development", NOTIFICATION_INGESTION_MODE: "synthetic" },
    {
      NODE_ENV: "test",
      NOTIFICATION_INGESTION_MODE: "synthetic",
      NOTIFICATION_TEST_USER_ID: user,
    },
    {
      NODE_ENV: "development",
      NOTIFICATION_INGESTION_MODE: "enabled",
      NOTIFICATION_TEST_USER_ID: user,
    },
  ])("fails closed without every development boundary %j", async (env) => {
    const db = { run: vi.fn(), runCollector: vi.fn() };
    const repository = policy.syntheticNotificationRepository(db as never, env);
    await expect(repository.get(user, user, user)).rejects.toMatchObject({
      status: 503,
    });
    expect(db.run).not.toHaveBeenCalled();
  });
  it("denies another user and real-bank source even with synthetic mode enabled", async () => {
    const db = { run: vi.fn(), runCollector: vi.fn() };
    const repository = policy.syntheticNotificationRepository(db as never, {
      NODE_ENV: "development",
      NOTIFICATION_INGESTION_MODE: "synthetic",
      NOTIFICATION_TEST_USER_ID: user,
    });
    await expect(
      repository.get("22222222-2222-4222-8222-222222222222", user, user),
    ).rejects.toMatchObject({ status: 503 });
    await expect(
      repository.create(user, user, {
        eventId: user,
        collectorVersion: 1,
        consentVersion: 1,
        sourceApp: "com.kbstar.kbbank",
        parserVersion: "kb-v1",
        type: "expense",
        amountKrw: 2000,
        counterpartyName: "Synthetic Shop",
        receivedAt: "2026-11-02T01:00:00.000Z",
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(db.run).not.toHaveBeenCalled();
    expect(db.runCollector).not.toHaveBeenCalled();
  });
  const pilot = { NODE_ENV: "development", NOTIFICATION_INGESTION_MODE: "live-pilot", NOTIFICATION_PILOT_USER_ID: user,
    NOTIFICATION_PILOT_SOURCE: "com.kbstar.kbbank", NOTIFICATION_PILOT_SESSION_ID:user,
    NOTIFICATION_PILOT_UNTIL:new Date(Date.now()+599000).toISOString() };
  const event = { eventId: user, collectorVersion: 1, consentVersion: 1,
    sourceApp: "com.kbstar.kbbank" as const, parserVersion: "kb-v1" as const, type: "expense" as const,
    amountKrw: 2000, counterpartyName: "Synthetic Shop", receivedAt: "2026-11-04T01:00:00.000Z" };
  const feeEvent = {
    ...event, sourceApp: "com.android.shell", parserVersion: "financial-message-v1", feeKrw: 370,
  } as const;
  const localFee = {
    NODE_ENV: "development", NOTIFICATION_INGESTION_MODE: "synthetic", NOTIFICATION_TEST_USER_ID: user,
    API_HOST: "127.0.0.1", API_DATABASE_URL: "postgresql://fixture:fixture@127.0.0.1:5432/account_book_consent_test",
  };
  it("only routes a fee from the disposable synthetic configuration to the collector transaction", async () => {
    const denied = Error("isolated collector denied");
    const db = { runCollector: vi.fn().mockRejectedValue(denied) };
    const repo = policy.syntheticNotificationRepository(db as never, localFee);
    await expect(repo.create(user, user, feeEvent)).rejects.toBe(denied);
    expect(db.runCollector).toHaveBeenCalledOnce();
  });
  it.each([
    { NODE_ENV: "production" },
    { API_HOST: "0.0.0.0" },
    { API_DATABASE_URL: undefined },
    { API_DATABASE_URL: localFee.API_DATABASE_URL.replace("127.0.0.1", "hosted.example.test") },
    { API_DATABASE_URL: localFee.API_DATABASE_URL.replace("account_book_consent_test", "account_book") },
    { API_DATABASE_URL: localFee.API_DATABASE_URL + "?host=hosted.example.test" },
  ])("does not reach the database for a fee outside the disposable fixture", async (change) => {
    const db = { runCollector: vi.fn() };
    const repo = policy.syntheticNotificationRepository(db as never, { ...localFee, ...change });
    await expect(repo.create(user, user, feeEvent)).rejects.toMatchObject({ status: 503 });
    expect(db.runCollector).not.toHaveBeenCalled();
  });
  it.each([
    {...pilot,NODE_ENV:"production"}, {...pilot,NODE_ENV:"test"},
    {...pilot,NOTIFICATION_PILOT_USER_ID:"invalid"}, {...pilot,NOTIFICATION_PILOT_USER_ID:undefined},
    {...pilot,NOTIFICATION_PILOT_SOURCE:undefined}, {...pilot,NOTIFICATION_PILOT_SOURCE:"com.kakao.talk"},
    {...pilot,NOTIFICATION_PILOT_SOURCE:"com.kakaobank.channel,viva.republica.toss"},
    {...pilot,NOTIFICATION_PILOT_SESSION_ID:undefined},{...pilot,NOTIFICATION_PILOT_UNTIL:undefined},
    {...pilot,NOTIFICATION_PILOT_UNTIL:"2045-01-01T00:00:00Z"},{...pilot,NOTIFICATION_PILOT_UNTIL:"2000-01-01T00:00:00Z"},
  ])("does not activate a live pilot without all gates %j", async env => {
    const db={run:vi.fn(),runCollector:vi.fn()};
    await expect(policy.syntheticNotificationRepository(db as never,env).create(user,user,event)).rejects.toMatchObject({status:503});
    expect(db.runCollector).not.toHaveBeenCalled();
  });
  it.each([
    ["com.android.shell","kb-v1"], ["com.kbstar.kbbank","toss-v1"],
    ["com.kakao.talk","kakao-v1"], ["com.google.android.apps.messaging","kb-v1"],
    ["com.kakaobank.channel","kakao-v1"], ["viva.republica.toss","toss-v1"],
  ])("rejects unsupported pilot source/parser %s/%s", async (sourceApp,parserVersion) => {
    const db={run:vi.fn(),runCollector:vi.fn()};
    await expect(policy.syntheticNotificationRepository(db as never,pilot).create(user,user,{...event,sourceApp,parserVersion} as never)).rejects.toMatchObject({status:503});
    expect(db.runCollector).not.toHaveBeenCalled();
  });
  it("does not admit newly classified payments in an existing one-shot live pilot", async () => {
    const db = { run: vi.fn(), runCollector: vi.fn() };
    const repo = policy.syntheticNotificationRepository(db as never, pilot);
    await expect(repo.create(user, user, { ...event, paymentInstrument: "kb-check-card" }))
      .rejects.toMatchObject({ status: 503 });
    expect(db.runCollector).not.toHaveBeenCalled();
  });
  it.each([
    ["com.kbstar.kbbank", "kb-v1", "com.kakaobank.channel", "kakao-v1"],
    ["com.kakaobank.channel", "kakao-v1", "viva.republica.toss", "toss-v1"],
    ["viva.republica.toss", "toss-v1", "com.kakaobank.channel", "kakao-v1"],
  ] as const)(
    "passes only armed source/parser into the existing DB authority boundary %s/%s", async (sourceApp,parserVersion,otherSource,otherParser) => {
      const gate=Error("DATABASE_AUTHORITY_GATE");
      const db={run:vi.fn(),runCollector:vi.fn(async()=>{throw gate;})};
      const repo=policy.syntheticNotificationRepository(db as never,{...pilot,NOTIFICATION_PILOT_SOURCE:sourceApp});
      const armedEvent={...event,sourceApp,parserVersion};
      await expect(repo.create(user,user,armedEvent)).rejects.toBe(gate);
      expect(db.runCollector).toHaveBeenCalledOnce();
      const other="22222222-2222-4222-8222-222222222222";
      await expect(repo.create(other,user,armedEvent)).rejects.toMatchObject({status:503});
      await expect(repo.create(user,other,armedEvent)).rejects.toMatchObject({status:503});
      await expect(repo.create(user,user,{...armedEvent,sourceApp:otherSource,parserVersion:otherParser})).rejects.toMatchObject({status:503});
      await expect(repo.create(user,user,{...armedEvent,parserVersion:otherParser})).rejects.toMatchObject({status:503});
      expect(db.runCollector).toHaveBeenCalledOnce();
    });
  it("refuses a second receipt for the dedicated pilot user while holding the ingestion lock", async () => {
    const query = vi.fn(async (sql:string) => {
      if (sql.includes("pg_advisory_xact_lock")) return {rows:[]};
      if (sql.includes("lock_notification_collector")) return {rows:[{allowed:true}]};
      if (sql.includes("event_id=$2")) return {rows:[]};
      if (sql.includes("from kb_pilot.window_state")) return {rows:[{state:"running"}]};
      if (sql.includes("from finance.notification_receipts where user_id=$1 limit 1")) return {rows:[{exists:1}]};
      throw Error("UNEXPECTED_LEDGER_ACCESS");
    });
    const db={runCollector:vi.fn(async (...args:unknown[])=>(args[4] as (x:unknown)=>Promise<unknown>)({query}))};
    await expect(policy.syntheticNotificationRepository(db as never,pilot).create(user,user,event)).rejects.toMatchObject({status:503});
    expect(query.mock.calls.map(([s])=>s)).toContainEqual(expect.stringContaining("for update"));
  });
  it("closes the KakaoBank window in the transaction that saves its first receipt", async () => {
    const first = {...event, sourceApp:"com.kakaobank.channel", parserVersion:"kakao-v1", counterpartyName:null} as const;
    const another = {...first, eventId:"22222222-2222-4222-8222-222222222222"};
    let window: "running" | "closed" = "running";
    let writes = 0;
    const stored = {event_id:first.eventId,transaction_id:user,time_needs_review:true,status:"stored"};
    const query = async (sql: string, params?: unknown[]) => {
      if (sql.includes("update kb_pilot.window_state set state='closed'")) {
        if (window==="running" && writes===1 &&
            params?.[0]===user && params?.[1]===user && params?.[2]===first.sourceApp) {
          window="closed";
          return {rows:[{state:window}],rowCount:1};
        }
        return {rows:[],rowCount:0};
      }
      if (sql.includes("pg_advisory_xact_lock") || sql.includes("collector_status")) return {rows:[]};
      if (sql.includes("lock_notification_collector")) return {rows:[{allowed:true}]};
      if (sql.includes("from kb_pilot.window_state")) return {rows:window==="running"?[{state:window}]:[]};
      if (sql.includes("from finance.notification_receipts") && sql.includes("event_id=$2"))
        return {rows:writes && params?.[1]===first.eventId?[stored]:[]};
      if (sql.includes("from finance.notification_receipts where user_id=$1 limit 1")) return {rows:writes?[stored]:[]};
      if (sql.includes('from "user".users')) return {rows:[{user_id:user}]};
      if (sql.includes('from "user".ledger_time_history')) return {rows:[{time_zone:"Asia/Seoul"}]};
      if (sql.includes("finance.notification_source_mappings") || sql.includes("finance.classification_rules")) return {rows:[],rowCount:0};
      if (sql.includes("insert into finance.transaction_history")) return {rows:[{id:user}]};
      if (sql.includes("insert into finance.notification_receipts")) {writes++;return {rows:[stored]};}
      throw Error("UNEXPECTED_TEST_QUERY");
    };
    const run=async (_u:string,cb:(c:unknown)=>unknown)=>cb({query});
    const runCollector=async (...args:unknown[])=>(args[4] as (c:unknown)=>unknown)({query});
    const repo=policy.syntheticNotificationRepository({run,runCollector} as never,{...pilot,NOTIFICATION_PILOT_SOURCE:first.sourceApp});
    await expect(repo.create(user,user,first)).resolves.toMatchObject({eventId:first.eventId,transactionId:user});
    expect(window).toBe("closed");
    await expect(repo.create(user,user,first)).rejects.toMatchObject({status:503});
    await expect(repo.create(user,user,another)).rejects.toMatchObject({status:503});
    await expect(repo.get(user,user,first.eventId)).resolves.toMatchObject({eventId:first.eventId,transactionId:user});
    expect(writes).toBe(1);
  });
  it("requires the armed user and session before exposing a payload-free eligibility response",async()=>{
    const query=vi.fn(async(s:string)=>({rows:s.includes("kb_pilot.window_state")?[{state:"running"}]:[]}));
    const db={run:vi.fn(async (_u:string,cb:(c:unknown)=>unknown)=>cb({query}))};
    const repo=policy.syntheticNotificationRepository(db as never,pilot);
    const other="22222222-2222-4222-8222-222222222222";
    for(const [u,s] of [[other,user],[user,other]]) await expect(repo.pilotEligibility(u,s)).rejects.toMatchObject({status:503});
    expect(db.run).not.toHaveBeenCalled();
    await expect(repo.pilotEligibility(user,user)).resolves.toEqual({eligible:true,sourceApp:"com.kbstar.kbbank"});
  });
  it.each([undefined, {}, {sourceApp:"com.kakao.talk"}, {sourceApp:"com.kakaobank.channel",parserVersion:"kakao-v1"}])("rejects an invalid direct pilot start without opening a window %j", (body)=>{
    const db={run:vi.fn(),runCollector:vi.fn()};
    const repo=policy.syntheticNotificationRepository(db as never,pilot);
    const controller=new NotificationTransactionsController(repo);
    const req={principal:{userId:user,sessionId:user},query:{},body} as FastifyRequest;
    expect(()=>controller.beginPilot(req)).toThrow(expect.objectContaining({status:400}));
    expect(db.run).not.toHaveBeenCalled();
  });
  it("does not consume readiness when the user selected a different supported source",async()=>{
    const db={run:vi.fn(async()=>{throw Error("UNEXPECTED_WINDOW_ACCESS");})};
    const repo=policy.syntheticNotificationRepository(db as never,pilot);
    const controller=new NotificationTransactionsController(repo);
    const req={principal:{userId:user,sessionId:user},query:{},body:{sourceApp:"viva.republica.toss"}} as FastifyRequest;
    await expect(controller.beginPilot(req)).rejects.toMatchObject({status:503});
    expect(db.run).not.toHaveBeenCalled();
  });
  it("does not switch a database-armed window to another source after API restart", async()=>{
    const query=vi.fn(async (sql:string, args?:string[])=>{
      if (!sql.includes("kb_pilot.window_state")) return {rows:[]};
      if (sql.includes("source_app=$3") && args?.[2]!=="com.kbstar.kbbank") return {rows:[]};
      return {rows:[{state:"running",remaining_ms:200}]};
    });
    const db={run:vi.fn(async (_u:string,cb:(c:unknown)=>unknown)=>cb({query}))};
    const repo=policy.syntheticNotificationRepository(db as never,{...pilot,NOTIFICATION_PILOT_SOURCE:"viva.republica.toss"});
    await expect(repo.pilotEligibility(user,user)).rejects.toMatchObject({status:503});
    await expect(repo.startPilot(user,user,"viva.republica.toss")).rejects.toMatchObject({status:503});
    expect(query).toHaveBeenCalledTimes(2);
  });
  it("always lets the armed user and session close their own window after a source configuration change", async () => {
    let state = "running";
    const query = async (sql: string, args: string[]) => {
      if (sql.includes("set state='closed'") && args[0] === user && args[1] === user &&
          (!sql.includes("source_app=$3") || args[2] === "com.kbstar.kbbank"))
        state = "closed";
      return { rows: [] };
    };
    const db = { run: async (_user: string, operation: (client: unknown) => unknown) => operation({ query }) };
    const repo = policy.syntheticNotificationRepository(db as never, {
      ...pilot, NOTIFICATION_PILOT_SOURCE: "viva.republica.toss",
    });
    const other = "22222222-2222-4222-8222-222222222222";
    await expect(repo.closePilot(other, user)).rejects.toMatchObject({ status: 503 });
    await expect(repo.closePilot(user, other)).rejects.toMatchObject({ status: 503 });
    expect(state).toBe("running");
    await expect(repo.closePilot(user, user)).resolves.toEqual({ closed: true });
    expect(state).toBe("closed");
  });
  it.each([
    { NOTIFICATION_PILOT_SOURCE: undefined },
    { NOTIFICATION_PILOT_SOURCE: "com.kakao.talk" },
    { NOTIFICATION_PILOT_UNTIL: "2000-01-01T00:00:00Z" },
  ])("allows only revocation for an otherwise identified trial with invalid configuration %j", async (invalid) => {
    let closed = false;
    const query = async (sql: string, args: string[]) => {
      if (sql.includes("set state='closed'") && args[0] === user && args[1] === user)
        closed = true;
      return { rows: [] };
    };
    const db = { run: async (_user: string, operation: (client: unknown) => unknown) => operation({ query }) };
    const repo = policy.syntheticNotificationRepository(db as never, { ...pilot, ...invalid });
    await expect(repo.startPilot(user, user, "com.kbstar.kbbank")).rejects.toMatchObject({ status: 503 });
    await expect(repo.pilotEligibility(user, user)).rejects.toMatchObject({ status: 503 });
    await expect(repo.create(user, user, event)).rejects.toMatchObject({ status: 503 });
    await expect(repo.get(user, user, user)).rejects.toMatchObject({ status: 503 });
    await expect(repo.closePilot(user, "22222222-2222-4222-8222-222222222222")).rejects.toMatchObject({ status: 503 });
    expect(closed).toBe(false);
    await expect(repo.closePilot(user, user)).resolves.toEqual({ closed: true });
    expect(closed).toBe(true);
  });
  it("admits only the stored event receipt via GET after closing the pilot", async()=>{
    const receiptRow={event_id:user,transaction_id:user,time_needs_review:true};
    const query=vi.fn(async (sql:string, args?:string[])=>{
      if (sql.includes("kb_pilot.window_state")) return {rows:[]};
      if (sql.includes("pg_advisory_xact_lock") || sql.includes("collector_status")) return {rows:[]};
      if (sql.includes("lock_notification_collector")) return {rows:[{allowed:true}]};
      if (sql.includes("event_id=$2") && args?.[1]===user) return {rows:[receiptRow]};
      return {rows:[]};
    });
    const run=vi.fn(async (_u:string,cb:(c:unknown)=>unknown)=>cb({query}));
    const runCollector=vi.fn(async (...args:unknown[])=>(args[4] as (c:unknown)=>unknown)({query}));
    const repo=policy.syntheticNotificationRepository({run,runCollector} as never,pilot);
    await expect(repo.create(user,user,event)).rejects.toMatchObject({status:503});
    expect(query.mock.calls.some(([sql])=>sql.includes("event_id=$2"))).toBe(false);
    const other="22222222-2222-4222-8222-222222222222";
    await expect(repo.get(user,other,user)).rejects.toMatchObject({status:503});
    await expect(repo.get(user,user,other)).rejects.toMatchObject({status:404});
    await expect(repo.get(user,user,user)).resolves.toEqual({eventId:user,transactionId:user,timeNeedsReview:true});
  });
  it("does not admit an unstarted, expired or closed database trial",async()=>{
    const query=vi.fn(async()=>({rows:[]}));
    const db={run:vi.fn(async (_u:string,cb:(c:unknown)=>unknown)=>cb({query}))};
    const repo=policy.syntheticNotificationRepository(db as never,pilot);
    await expect(repo.pilotEligibility(user,user)).rejects.toMatchObject({status:503});
    await expect(repo.startPilot(user,user,"com.kbstar.kbbank")).rejects.toMatchObject({status:503});
    expect(query.mock.calls).toHaveLength(2);
  });
  it("caps the handset deadline at the earlier of the database and operator cutoffs", async()=>{
    let dbMs=200;
    const query=vi.fn(async()=>({rows:[{remaining_ms:dbMs}]}));
    const db={run:vi.fn(async (_u:string,cb:(c:unknown)=>unknown)=>cb({query}))};
    const repo=policy.syntheticNotificationRepository(db as never,{...pilot,NOTIFICATION_PILOT_UNTIL:new Date(Date.now()+15000).toISOString()});
    await expect(repo.startPilot(user,user,"com.kbstar.kbbank")).resolves.toEqual({eligible:true,sourceApp:"com.kbstar.kbbank",remainingMs:200});
    dbMs=600000; const remaining=(await repo.startPilot(user,user,"com.kbstar.kbbank")).remainingMs;
    expect(remaining).toBeGreaterThan(0);expect(remaining).toBeLessThanOrEqual(15000);
    dbMs=0;await expect(repo.startPilot(user,user,"com.kbstar.kbbank")).rejects.toMatchObject({status:503});
  });
  it("denies a new KakaoBank write at ten minutes even while the DB window still appears running", async () => {
    const now = new Date("2026-12-11T00:00:00.000Z");
    vi.useFakeTimers({toFake:["Date","performance"]});
    try {
      vi.setSystemTime(now);
      const databaseCheck=Error("DATABASE_AUTHORITY_GATE");
      const db={run:vi.fn(),runCollector:vi.fn(async()=>{throw databaseCheck;})};
      const repo=policy.syntheticNotificationRepository(db as never,{
        ...pilot, NOTIFICATION_PILOT_SOURCE:"com.kakaobank.channel",
        NOTIFICATION_PILOT_UNTIL:new Date(now.getTime()+600000).toISOString(),
      });
      const input={...event, sourceApp:"com.kakaobank.channel", parserVersion:"kakao-v1"} as const;
      await vi.advanceTimersByTimeAsync(599999);
      await expect(repo.create(user,user,input)).rejects.toBe(databaseCheck);
      await vi.advanceTimersByTimeAsync(1);
      await expect(repo.create(user,user,input)).rejects.toMatchObject({status:503});
      expect(db.runCollector).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
