import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

/** 프로젝트 도구를 우선 사용한다. 도구와 기존 DB 위치를 따로 선택하며 DB를 생성하지 않는다. */
export function localRuntimePaths(root, environment = process.env) {
  const candidates = [environment.LOCALAPPDATA,
    environment.USERPROFILE ? join(environment.USERPROFILE, 'AppData/Local') : undefined]
    .filter(value => typeof value === 'string' && value.length > 0);
  if (!candidates.length) throw Error('LOCAL_DATA_ROOT_MISSING');
  const local = candidates.find(base =>
    existsSync(join(base, 'account-book-android/sdk/platform-tools/adb.exe'))
    && existsSync(join(base, 'account-book-android/postgres17/bin/pg_ctl.exe')))
    ?? candidates[0];
  const dataDirectory = 'Temp/account-book-ingestion-20261102-runtime/data';
  const dataLocal = candidates.find(base => existsSync(join(base, dataDirectory))) ?? local;
  const projectAdb = join(root, 'output/mobile-local/tools/platform-tools/adb.exe');
  const projectPg = join(root, 'output/mobile-local/tools/postgres17/bin/pg_ctl.exe');
  return {
    adb: existsSync(projectAdb) ? projectAdb : join(local, 'account-book-android/sdk/platform-tools/adb.exe'),
    pg: existsSync(projectPg) ? projectPg : join(local, 'account-book-android/postgres17/bin/pg_ctl.exe'),
    data: join(dataLocal, dataDirectory),
    cert: join(root, 'output/android-device-2026-10-28/tls/localhost.pem'),
    ca: join(root, 'output/android-device-2026-10-28/tls/ca.pem'),
    key: join(root, 'output/android-device-2026-10-28/tls/localhost-key.pem'),
    api: join(root, 'apps/api/dist/main.js'),
    expo: join(root, 'apps/mobile/node_modules/expo/bin/cli'),
  };
}

/** 파일 내용은 읽거나 만들지 않고 누락된 준비물의 고정 이름과 경로만 돌려준다. */
export function missingPrerequisites(paths) {
  return Object.entries(paths).filter(([, path]) => !existsSync(path));
}

/** adb devices 출력에서 승인된 단일 USB 기기만 선택한다. 미연결은 null이다. */
export function selectDevice(output) {
  const devices = output.split(/\r?\n/u).map(line => line.trim().split(/\s+/u))
    .filter(parts => ['device', 'unauthorized', 'offline'].includes(parts[1]));
  if (devices.length > 1) throw Error('USB_MULTIPLE_DEVICES');
  if (!devices.length) return null;
  if (devices[0][1] === 'unauthorized') throw Error('USB_UNAUTHORIZED');
  if (devices[0][1] === 'offline') throw Error('USB_OFFLINE');
  return devices[0][0];
}

/** 실행기가 만든 Metro의 앱 이름과 checkout 경로를 확인한다. */
export function isProjectMetro(manifest, root) {
  const client = manifest?.extra?.expoClient;
  return client?.slug === 'account-book-dev'
    && typeof client?._internal?.projectRoot === 'string'
    && resolve(client._internal.projectRoot) === resolve(root, 'apps/mobile');
}

/** 기존 Metro의 환경변수는 manifest로 검증할 수 없어 새 관리자에서는 재사용하지 않는다. */
export function assertMetroAvailable(available) {
  if (!available) throw Error('METRO_NOT_MANAGED');
}

/** 종료 실패 시 제어 서버를 보존한다. 중복 요청을 합치고 다음 요청에서 재시도한다. */
export function createStopHandler({ stopChildren, cleanup, setPhase }) {
  let inFlight = false;
  let completed = false;
  return async () => {
    if (inFlight || completed) return;
    inFlight = true;
    setPhase('stopping');
    try {
      if (await stopChildren() !== 0) { setPhase('stop_failed'); return; }
      await cleanup();
      completed = true;
      setPhase('stopped');
    } catch { setPhase('stop_failed'); }
    finally { inFlight = false; }
  };
}

/** DB 읽기 결과를 검사한다. 이 도구에는 생성·초기화·마이그레이션 경로가 없다. */
export function assertFixture(identity, fixtureCount) {
  if (identity?.name !== 'account_book_core_test' || identity?.owner !== 'app_core_test_owner' || fixtureCount !== 1) {
    throw Error('DATABASE_IDENTITY_MISMATCH');
  }
}

/** Next가 암묵적으로 읽을 설정 파일에 허용하지 않은 서버 변수가 있으면 중지한다. */
export function assertWebEnvironment(root) {
  for (const name of ['.env', '.env.local', '.env.test', '.env.test.local', '.env.development', '.env.development.local']) {
    const file = join(root, 'apps/web', name);
    if (existsSync(file) && Object.keys(parseEnv(readFileSync(file, 'utf8')))
      .some(key => !['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'AUTH_ADAPTER_MODE'].includes(key))) {
      throw Error('ENV_AUTOLOAD_REFUSED');
    }
  }
}

/** localhost 전용 실행기 제어. 토큰 없이 상태 조회나 종료를 할 수 없다. */
export async function createControl({ root, token, port, status, stop }) {
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (request.headers.origin || request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(403).end(); return;
    }
    if (request.method === 'GET' && request.url === '/status') {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ root, phase: status() }));
    } else if (request.method === 'POST' && request.url === '/stop') {
      response.writeHead(202).end(); void stop();
    } else response.writeHead(404).end();
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  await new Promise((accept, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', accept);
  });
  return server;
}
