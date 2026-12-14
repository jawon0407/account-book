import { execFile, spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes, X509Certificate } from 'node:crypto';
import { closeSync, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { buildPlaywrightServerEnvironments } from '../../tests/e2e/playwright-environment.ts';
import { stopStack } from '../../tests/e2e/device/lifecycle.ts';
import { assertFixture, assertMetroAvailable, assertWebEnvironment, createControl, createStopHandler, isProjectMetro, localRuntimePaths, missingPrerequisites, selectDevice } from './policy.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = join(root, 'output/mobile-local');
const stateFile = join(output, 'launcher.json');
const runFile = promisify(execFile);
const controlPort = 4512;
const testUser = '123e4567-e89b-42d3-a456-426614174001';
// Existing synthetic-only local fixture. No production connection string is accepted.
const database = 'postgresql://postgres:postgres@127.0.0.1:5432/account_book_core_test';
const paths = localRuntimePaths(root);
const inherited = Object.fromEntries(Object.entries(process.env).filter(([key, value]) =>
  value !== undefined && /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|LOCALAPPDATA|APPDATA)$/iu.test(key)));

/** 포트 사용 중이면 충돌로 처리한다. 기존 프로세스를 찾아 강제 종료하지 않는다. */
async function portAvailable(port) {
  const server = createServer();
  try {
    await new Promise((accept, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', accept); });
    return true;
  } catch (error) {
    if (error.code === 'EADDRINUSE') return false;
    throw error;
  } finally { if (server.listening) await new Promise(resolve => server.close(resolve)); }
}

/** 운영 환경 로딩·인증서 만료·필수 파일 누락을 서버 생성 전에 검사한다. */
function preflight() {
  if (process.version !== 'v22.15.1') throw Error('NODE_VERSION');
  const missing = missingPrerequisites(paths);
  if (missing.length) {
    const labels = { adb: 'Android USB 연결 도구', pg: 'PostgreSQL 실행 도구', data: '기존 합성 DB 폴더',
      cert: 'HTTPS 인증서', ca: 'HTTPS 신뢰 인증서', key: 'HTTPS 키 파일', api: 'API 빌드 결과', expo: '모바일 개발 서버' };
    for (const [name, path] of missing) console.error(`찾지 못한 준비물: ${labels[name]}\n확인 경로: ${path}`);
    throw Error('LOCAL_PREREQUISITE_MISSING');
  }
  const certificate = new X509Certificate(readFileSync(paths.cert));
  if (Date.parse(certificate.validFrom) > Date.now() || Date.parse(certificate.validTo) <= Date.now()) throw Error('TEST_CERT_EXPIRED');
  assertWebEnvironment(root);
  console.log(`HTTPS 인증서 만료: ${certificate.validTo}`);
}

/** 기존 클러스터만 기동하고 DB 이름·소유자·합성 사용자로 대상 DB를 검증한다. */
async function databaseReady() {
  try { await runFile(paths.pg, ['status', '-D', paths.data], { windowsHide: true, timeout: 10000 }); }
  catch (error) {
    if (error.code !== 3) throw Error('DATABASE_STATUS_FAILED', { cause: error });
    if (!await portAvailable(5432)) throw Error('DATABASE_PORT_BUSY', { cause: error });
    await runFile(paths.pg, ['start', '-D', paths.data, '-l', join(output, 'postgres.log'), '-w', '-t', '30'],
      { windowsHide: true, timeout: 35000 });
  }
  const { Client } = createRequire(join(root, 'tests/database/package.json'))('pg');
  const client = new Client({ connectionString: database, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
  try {
    await client.connect();
    const identity = (await client.query('select current_database() as name, pg_get_userbyid(datdba) as owner from pg_database where datname=current_database()')).rows[0];
    const fixture = (await client.query('select count(*)::int as n from auth.users where id=$1 and email=$2', [testUser, 'verified@example.test'])).rows[0];
    assertFixture(identity, fixture?.n);
  } finally { await client.end(); }
}

/** 현재 checkout의 Expo manifest인지 확인한다. 단순 포트 점유만으로 재사용하지 않는다. */
async function metroMatches() {
  try {
    const response = await fetch('http://127.0.0.1:8081/', {
      headers: { accept: 'application/expo+json', 'expo-platform': 'android' }, signal: AbortSignal.timeout(3000),
    });
    return response.ok && isProjectMetro(await response.json(), root);
  } catch { return false; }
}

/** TLS 검증을 끄지 않고 이 개발 인증서만 신뢰해서 로그인 화면의 준비 상태를 확인한다. */
function webReady() {
  return new Promise((resolve, reject) => {
    const req = request('https://localhost:3000/login', { ca: readFileSync(paths.ca), family: 4, timeout: 15000 }, response => {
      response.resume(); response.once('end', () => response.statusCode === 200 ? resolve() : reject(Error('WEB_NOT_READY')));
    });
    req.once('error', reject);
    req.once('timeout', () => req.destroy(Error('WEB_TIMEOUT')));
    req.end();
  });
}

/** 각 서버의 HTTP 응답이 확인되기 전에는 ready라고 표시하지 않는다. */
async function waitUntilReady(stopping) {
  const deadline = Date.now() + 300000;
  let pending = 'HEALTH_PENDING';
  while (Date.now() < deadline) {
    if (stopping()) throw Error('START_CANCELLED');
    try {
      pending = 'HEALTH_PENDING';
      await Promise.all([4510, 4511].map(async port => {
        const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
        if (!response.ok) throw Error('HEALTH_PENDING');
      }));
      pending = 'METRO_PENDING';
      if (!await metroMatches()) throw Error('METRO_PENDING');
      pending = 'WEB_PENDING';
      await webReady(); return;
    } catch { await delay(1000); }
  }
  throw Error(`SERVER_READY_TIMEOUT_${pending}`);
}

/** 백그라운드 관리자가 직접 생성한 자식만 보관하고 종료한다. 기존 DB는 보존한다. */
async function serve() {
  const token = randomBytes(32).toString('hex');
  let phase = 'starting';
  let stopping = false;
  const children = [];
  const stop = createStopHandler({
    stopChildren: () => stopStack(children, async () => {}, false),
    setPhase: value => { stopping = true; phase = value; },
    cleanup: async () => {
      if (existsSync(stateFile) && JSON.parse(readFileSync(stateFile, 'utf8')).token === token) unlinkSync(stateFile);
      await new Promise(resolve => control.close(resolve));
    },
  });
  const control = await createControl({ root, token, port: controlPort, status: () => phase, stop });
  writeFileSync(stateFile, JSON.stringify({ root, token }), { mode: 0o600 });
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());
  function start(name, args, cwd, env) {
    if (stopping) throw Error('START_CANCELLED');
    const log = createWriteStream(join(output, `${name}.log`), { flags: 'a' });
    const child = spawn(process.execPath, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
    child.once('close', () => { log.end(); if (!stopping) void stop(); });
    child.once('error', () => { console.error(`${name}: PROCESS_START_FAILED`); void stop(); });
  }
  try {
    preflight();
    for (const port of [3000, 4510, 4511]) if (!await portAvailable(port)) throw Error(`PORT_BUSY_${port}`);
    assertMetroAvailable(await portAvailable(8081));
    await databaseReady();
    const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const envs = buildPlaywrightServerEnvironments({ inherited,
      apiDatabaseUrl: 'postgresql://app_api:account-book-e2e-only@127.0.0.1:5432/account_book_core_test',
      databaseUrl: 'postgresql://app_session_bff:account-book-e2e-only@127.0.0.1:5432/account_book_core_test',
      baseURL: 'https://localhost:3000', csrfKey: randomBytes(32).toString('base64url'), sessionKey: randomBytes(32).toString('base64url'),
      delegatedPrivateKey: pair.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url'),
      delegatedPublicKey: pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'),
    });
    start('idp', ['--import', 'tsx', 'tests/e2e/test-idp-server.ts'], root, envs.idp);
    start('api', ['dist/main.js'], join(root, 'apps/api'), { ...envs.api, NODE_ENV: 'development',
      NOTIFICATION_INGESTION_MODE: 'synthetic', NOTIFICATION_TEST_USER_ID: testUser });
    start('web', [createRequire(join(root, 'apps/web/package.json')).resolve('next/dist/bin/next'), 'dev', '--hostname', '127.0.0.1',
      '--port', '3000', '--experimental-https', '--experimental-https-cert', paths.cert, '--experimental-https-key', paths.key],
    join(root, 'apps/web'), { ...envs.web, NEXT_TELEMETRY_DISABLED: '1' });
    start('metro', ['--dns-result-order=ipv4first', 'node_modules/expo/bin/cli', 'start', '--dev-client', '--localhost', '--port', '8081', '--max-workers', '2'],
      join(root, 'apps/mobile'), { ...inherited, EXPO_PUBLIC_API_ORIGIN: 'https://localhost:3000', EXPO_NO_DOTENV: '1', EXPO_NO_TELEMETRY: '1' });
    await waitUntilReady(() => stopping);
    if (!stopping) { phase = 'ready'; console.log('READY: synthetic-only localhost stack'); }
  } catch (error) {
    console.error(safeCode(error)); await stop(); process.exitCode = 1;
  }
}

/** 상태 파일의 임의 주소로 접속하지 않고 고정 loopback 제어 포트에만 요청한다. */
async function controlRequest(action) {
  if (!existsSync(stateFile)) return null;
  const state = JSON.parse(readFileSync(stateFile, 'utf8'));
  if (state.root !== root || !/^[a-f0-9]{64}$/u.test(state.token)) throw Error('CONTROL_STATE_INVALID');
  let response;
  try {
    response = await fetch(`http://127.0.0.1:${controlPort}/${action}`, { method: action === 'stop' ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${state.token}` }, signal: AbortSignal.timeout(2000) });
  } catch { return null; }
  if (!response.ok) throw Error('CONTROL_IDENTITY_MISMATCH');
  if (action === 'stop') return true;
  const result = await response.json();
  if (result.root !== root) throw Error('CONTROL_IDENTITY_MISMATCH');
  return result;
}

/** USB reverse는 승인된 기기에만 적용한다. 권한 설정이나 앱 설치는 변경하지 않는다. */
async function connectUsb() {
  try {
    const { stdout } = await runFile(paths.adb, ['devices'], { windowsHide: true, timeout: 10000 });
    const serial = selectDevice(stdout);
    if (!serial) { console.log('USB 기기 없음: 휴대폰 연결 후 시작 파일을 다시 실행해 주세요.'); return; }
    for (const port of [3000, 8081]) await runFile(paths.adb, ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`], { windowsHide: true, timeout: 10000 });
    console.log('USB 연결 완료. 휴대폰에서 Account Book Dev를 열어 주세요.');
  } catch (error) { console.log(`USB 확인 필요 (${safeCode(error)}). 서버는 유지됩니다. 연결 후 시작 파일을 다시 실행해 주세요.`); }
}

/** 예외의 원문(환경 값/SQL/개인 경로 등)은 사용자 로그에 출력하지 않는다. */
function safeCode(error) {
  return /^[A-Z][A-Z0-9_]+$/u.test(error?.message ?? '') ? error.message : 'LOCAL_TOOL_FAILED';
}

async function main() {
  mkdirSync(output, { recursive: true });
  const action = process.argv[2];
  if (action === 'serve') return serve();
  if (action === 'check') { preflight(); console.log('필수 파일 및 설정 확인 완료. 서버 상태는 시작할 때 확인합니다.'); return; }
  if (action === 'stop') {
    if (!await controlRequest('stop')) { console.log('이 실행기가 관리하는 서버가 없습니다. 다른 서버는 종료하지 않았습니다.'); return; }
    for (let attempt = 0; attempt < 75; attempt += 1) {
      if (await portAvailable(controlPort)) { console.log('앱 서버 종료 완료. 기존 테스트 DB와 먼저 켜져 있던 Metro는 보존했습니다.'); return; }
      if ((await controlRequest('status'))?.phase === 'stop_failed') throw Error('STOP_FAILED_RETRY');
      await delay(1000);
    }
    throw Error('STOP_TIMEOUT');
  }
  if (action !== 'start') throw Error('UNKNOWN_ACTION');
  preflight();
  let state = await controlRequest('status');
  if (!state) {
    if (!await portAvailable(controlPort)) throw Error('CONTROL_PORT_BUSY');
    const log = openSync(join(output, 'launcher.log'), 'a');
    const child = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), 'serve'],
      { cwd: root, env: inherited, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
    child.unref(); closeSync(log);
    console.log('테스트 DB·인증·API·화면 서버를 준비하고 있습니다. 최초 실행은 최대 5분 걸릴 수 있습니다.');
  } else console.log('기존 실행기를 재사용합니다. 서버를 중복 실행하지 않습니다.');
  for (let attempt = 0; attempt < 330; attempt += 1) {
    state = await controlRequest('status');
    if (state?.phase === 'stop_failed') throw Error('STOP_FAILED_RETRY');
    if (state?.phase === 'ready') {
      if (!await metroMatches()) throw Error('METRO_NOT_READY_RESTART_REQUIRED');
      await webReady();
      await connectUsb();
      console.log('준비 완료! 모바일 개발 주소: http://localhost:8081');
      console.log('PC 장부: https://localhost:3000/login (합성 테스트 계정만 사용)');
      console.log('이 창은 닫아도 됩니다. 종료: powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/mobile-local/launch.ps1 -Action stop');
      return;
    }
    if (attempt > 5 && !state && await portAvailable(controlPort)) throw Error('START_FAILED_SEE_LAUNCHER_LOG');
    await delay(1000);
  }
  throw Error('START_TIMEOUT_SEE_LAUNCHER_LOG');
}

try { await main(); }
catch (error) {
  console.error(`실행하지 못했습니다: ${safeCode(error)}`);
  console.error('안내: docs/guides/mobile-local-launcher.ko.md / 로그: output/mobile-local/launcher.log');
  process.exitCode = 1;
}
