const { test } = require('node:test');
const assert = require('node:assert/strict');
const { inspectPilot } = require('./kb-pilot/inspect.cjs');
const good = [
  "package: name='com.accountbook.dev.kbpilot' versionCode='1'","application-label:'Account Book Bank Pilot'",
  "launchable-activity: name='com.accountbook.kbpilot.PilotActivity'",'application-debuggable'
].join('\n');
const xml = 'E: application\n A: android:allowBackup(0x01010280)=(type 0x12)0x0\n A: android:usesCleartextTraffic(0x010104ec)=(type 0x12)0x0\n A: android:name="com.accountbook.notificationaccess.NotificationAccessService"';
const config = 'SYNTHETIC_CAPTURE_ONLY = false; BACKGROUND_CAPTURE_ENABLED = true; LIVE_CAPTURE_ENABLED = true; CAPTURE_API_ORIGIN = "https://localhost:3420";';
test('rejects synthetic, shared, instrumented, or nonlocal pilot artifacts',()=>{
  assert.doesNotThrow(()=>inspectPilot(good,xml,config));
  for(const [b,m,c] of [[good.replace('kbpilot','dev'),xml,config],[good.replace('Bank Pilot','KB Pilot'),xml,config],
    [good,xml+'\n E: instrumentation',config],[good,xml+'\n android.permission.READ_SMS',config],
    [good,xml+'\n expo.modules.devlauncher.compose.AuthActivity',config],[good,xml,config.replace('3420','3000')],
    [good,xml,config.replace('LIVE_CAPTURE_ENABLED = true','LIVE_CAPTURE_ENABLED = false')],[good,xml.replace('allowBackup','allowBackupOmitted'),config]]) {
    assert.throws(()=>inspectPilot(b,m,c));
  }
});
