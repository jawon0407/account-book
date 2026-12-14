import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import * as policy from './policy.mjs';

test('사용자 설치 폴더가 없어도 프로젝트 도구를 사용하고 DB 경로는 유지한다', () => {
  const root = mkdtempSync(join(tmpdir(), 'launcher-portable-'));
  try {
    const local = join(root, 'user-local');
    const adb = join(root, 'output/mobile-local/tools/platform-tools/adb.exe');
    const pg = join(root, 'output/mobile-local/tools/postgres17/bin/pg_ctl.exe');
    const data = join(local, 'Temp/account-book-ingestion-20261102-runtime/data');
    for (const file of [adb, pg]) {
      mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, 'fixture');
    }
    mkdirSync(data, { recursive: true });
    const result = policy.localRuntimePaths(root, { LOCALAPPDATA: local });
    assert.equal(result.adb, adb);
    assert.equal(result.pg, pg);
    assert.equal(result.data, data);
    assert.deepEqual(policy.missingPrerequisites({ adb: result.adb, pg: result.pg, data: result.data }), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('프로젝트 도구가 있을 때도 격리 폴더 대신 기존 DB 위치만 따로 찾는다', () => {
  const root = mkdtempSync(join(tmpdir(), 'launcher-portable-'));
  try {
    const profile = join(root, 'profile');
    const data = join(profile, 'AppData/Local/Temp/account-book-ingestion-20261102-runtime/data');
    mkdirSync(data, { recursive: true });
    const result = policy.localRuntimePaths(root, { LOCALAPPDATA: join(root, 'redirected'), USERPROFILE: profile });
    assert.equal(result.data, data);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('격리된 LOCALAPPDATA 대신 현재 사용자에게 실제 설치된 도구 폴더를 찾는다', () => {
  const root = mkdtempSync(join(tmpdir(), 'launcher-paths-'));
  try {
    const profile = join(root, 'profile');
    const actual = join(profile, 'AppData/Local');
    for (const relative of ['account-book-android/sdk/platform-tools/adb.exe', 'account-book-android/postgres17/bin/pg_ctl.exe']) {
      const file = join(actual, relative);
      mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, 'fixture');
    }
    const result = policy.localRuntimePaths(root, { USERPROFILE: profile, LOCALAPPDATA: join(root, 'redirected') });
    assert.equal(result.adb, join(actual, 'account-book-android/sdk/platform-tools/adb.exe'));
    assert.equal(result.data, join(actual, 'Temp/account-book-ingestion-20261102-runtime/data'));
    assert.equal(result.api, join(root, 'apps/api/dist/main.js'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('정상 LOCALAPPDATA에 설치되어 있으면 기존 경로를 유지한다', () => {
  const root = mkdtempSync(join(tmpdir(), 'launcher-paths-'));
  try {
    const actual = join(root, 'custom-local');
    for (const relative of ['account-book-android/sdk/platform-tools/adb.exe', 'account-book-android/postgres17/bin/pg_ctl.exe']) {
      const file = join(actual, relative);
      mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, 'fixture');
    }
    assert.equal(policy.localRuntimePaths(root, { USERPROFILE: join(root, 'profile'), LOCALAPPDATA: actual }).pg,
      join(actual, 'account-book-android/postgres17/bin/pg_ctl.exe'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('실제 누락 항목의 이름과 경로를 반환하며 파일은 만들지 않는다', () => {
  const root = mkdtempSync(join(tmpdir(), 'launcher-missing-'));
  try {
    const found = join(root, 'present');
    const missing = join(root, 'absent');
    writeFileSync(found, 'fixture');
    assert.deepEqual(policy.missingPrerequisites({ adb: found, api: missing }), [['api', missing]]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('USB 대상은 승인된 한 대만 선택하고, 미연결은 서버 준비를 막지 않는다', () => {
  assert.equal(policy.selectDevice('List of devices attached\n'), null);
  assert.equal(policy.selectDevice('List of devices attached\nfixture-1\tdevice\n'), 'fixture-1');
  assert.throws(() => policy.selectDevice('fixture-1\tunauthorized\n'), /USB_UNAUTHORIZED/);
  assert.throws(() => policy.selectDevice('a\tdevice\nb\tdevice\n'), /USB_MULTIPLE_DEVICES/);
  assert.throws(() => policy.selectDevice('a\toffline\n'), /USB_OFFLINE/);
});

test('다른 checkout 또는 다른 앱의 Metro를 재사용하지 않는다', () => {
  const root = join(tmpdir(), 'local-launcher');
  const client = { slug: 'account-book-dev', _internal: { projectRoot: join(root, 'apps/mobile') } };
  assert.equal(policy.isProjectMetro({ extra: { expoClient: client } }, root), true);
  assert.equal(policy.isProjectMetro({ extra: { expoClient: { ...client, _internal: { projectRoot: '/elsewhere' } } } }, root), false);
  assert.equal(policy.isProjectMetro({}, root), false);
});

test('실행기가 소유하지 않은 Metro는 같은 프로젝트라도 재사용하지 않는다', () => {
  assert.doesNotThrow(() => policy.assertMetroAvailable(true));
  assert.throws(() => policy.assertMetroAvailable(false), /METRO_NOT_MANAGED/);
});

test('종료 실패 시 제어 상태를 보존하고 다음 종료 요청으로 재시도한다', async () => {
  let attempts = 0;
  let cleaned = 0;
  let phase = 'ready';
  const stop = policy.createStopHandler({
    stopChildren: async () => ++attempts === 1 ? 1 : 0,
    cleanup: async () => { cleaned += 1; },
    setPhase: value => { phase = value; },
  });
  await stop();
  assert.equal(phase, 'stop_failed');
  assert.equal(cleaned, 0);
  await stop();
  assert.equal(phase, 'stopped');
  assert.equal(cleaned, 1);
  await stop();
  assert.equal(attempts, 2);
});

test('중복 종료 요청은 정리를 한 번만 실행하고 예외도 실패 상태로 남긴다', async () => {
  let attempts = 0;
  let phase = 'ready';
  const stop = policy.createStopHandler({
    stopChildren: async () => { attempts += 1; throw Error('fixture failure'); },
    cleanup: async () => { assert.fail('failed children must retain control'); },
    setPhase: value => { phase = value; },
  });
  await Promise.all([stop(), stop()]);
  assert.equal(attempts, 1);
  assert.equal(phase, 'stop_failed');
});

test('기존 합성 DB의 이름·소유자·시험 사용자 모두 확인한다', () => {
  assert.doesNotThrow(() => policy.assertFixture({ name: 'account_book_core_test', owner: 'app_core_test_owner' }, 1));
  assert.throws(() => policy.assertFixture({ name: 'production', owner: 'app_core_test_owner' }, 1), /DATABASE_IDENTITY/);
  assert.throws(() => policy.assertFixture({ name: 'account_book_core_test', owner: 'postgres' }, 1), /DATABASE_IDENTITY/);
  assert.throws(() => policy.assertFixture({ name: 'account_book_core_test', owner: 'app_core_test_owner' }, 0), /DATABASE_IDENTITY/);
});

test('Next의 env 자동 로딩에 서버 비밀 설정이 있으면 값 노출 없이 중지한다', () => {
  const root = mkdtempSync(join(tmpdir(), 'launcher-env-'));
  try {
    mkdirSync(join(root, 'apps/web'), { recursive: true });
    writeFileSync(join(root, 'apps/web/.env.local'), 'SUPABASE_URL=https://example.test\nAUTH_ADAPTER_MODE=supabase');
    assert.doesNotThrow(() => policy.assertWebEnvironment(root));
    writeFileSync(join(root, 'apps/web/.env.local'), 'DATABASE_URL=do-not-print-this');
    assert.throws(() => policy.assertWebEnvironment(root), error => error.message === 'ENV_AUTOLOAD_REFUSED');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('종료 제어는 인증 토큰과 POST가 모두 필요하며 브라우저 Origin을 거절한다', async () => {
  let stopped = 0;
  const control = await policy.createControl({ root: 'test-root', token: 'test-token', port: 0,
    status: () => 'ready', stop: () => { stopped += 1; } });
  const base = `http://127.0.0.1:${control.address().port}`;
  try {
    assert.equal((await fetch(`${base}/stop`, { method: 'POST' })).status, 403);
    assert.equal((await fetch(`${base}/stop`, { headers: { authorization: 'Bearer test-token' } })).status, 404);
    assert.equal((await fetch(`${base}/stop`, { method: 'POST', headers: { authorization: 'Bearer test-token', origin: 'https://other.test' } })).status, 403);
    assert.equal(stopped, 0);
    const response = await fetch(`${base}/status`, { headers: { authorization: 'Bearer test-token' } });
    assert.deepEqual(await response.json(), { root: 'test-root', phase: 'ready' });
    assert.equal((await fetch(`${base}/stop`, { method: 'POST', headers: { authorization: 'Bearer test-token' } })).status, 202);
    assert.equal(stopped, 1);
  } finally { await new Promise(resolve => control.close(resolve)); }
});
