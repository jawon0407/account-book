const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
function inspectPilot(badging, manifest, config) {
  for (const value of ["package: name='com.accountbook.dev.kbpilot'", "application-label:'Account Book Bank Pilot'",
    "launchable-activity: name='com.accountbook.kbpilot.PilotActivity'", "application-debuggable"]) assert.ok(badging.includes(value), value);
  for (const value of ['SYNTHETIC_CAPTURE_ONLY = false;', 'LIVE_CAPTURE_ENABLED = true;', 'BACKGROUND_CAPTURE_ENABLED = true;',
    'CAPTURE_API_ORIGIN = "https://localhost:3420";']) assert.ok(config.includes(value),value);
  assert.match(manifest,/android:allowBackup\(0x[\da-f]+\)=\(type 0x12\)0x0\b/i);
  assert.match(manifest,/android:usesCleartextTraffic\(0x[\da-f]+\)=\(type 0x12\)0x0\b/i);
  assert.ok(manifest.includes('com.accountbook.notificationaccess.NotificationAccessService'));
  assert.doesNotMatch(manifest,/E: instrumentation|com\.accountbook\.probe\.|expo\.modules\.devlauncher\.|android\.permission\.(?:READ_SMS|RECEIVE_SMS|SYSTEM_ALERT_WINDOW)|scheme[^\n]*account-book-dev/);
}
module.exports = {inspectPilot};
if (require.main === module) {
  const [aapt,apk,config] = process.argv.slice(2);
  const dump = (...args)=>execFileSync(aapt,['dump',...args],{encoding:'utf8',windowsHide:true});
  inspectPilot(dump('badging',apk),dump('xmltree',apk,'AndroidManifest.xml'),readFileSync(config,'utf8'));
  console.log('Verified: separate Bank Pilot debug package, local HTTPS, no test instrumentation or dev launcher.');
}
