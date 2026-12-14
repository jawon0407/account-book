const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const shell = process.platform === "win32" ? "powershell" : "pwsh";
const unavailable =
  spawnSync(shell, ["-NoProfile", "-Command", "exit 0"]).error?.code ===
  "ENOENT";
const script = path.join(__dirname, "reminder-probe/check-scenario-launch.ps1");
// A controlled adb boundary lets the real checker see a recycled process
// without interrupting a handset or injecting a fault into the app.
function check(mode, requireCold = false) {
  return spawnSync(
    shell,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `
    $ErrorActionPreference='Stop'
    $pkg='com.accountbook.dev.reminderscenario'
    $global:polls=0
    function Start-Sleep {}
    function TestAdb {
      $global:LASTEXITCODE=0
      $cmd=$args -join ' '
      if($cmd -like '*resolve-activity*') { return "$pkg/com.accountbook.probe.BillActivity" }
      if($cmd -like '*am start *') {
        if($env:TEST_LAUNCH_MODE -eq 'icon' -and ($cmd -notlike '*android.intent.action.MAIN*' -or $cmd -notlike '*android.intent.category.LAUNCHER*')) { throw 'Wrong intent' }
        if($env:TEST_LAUNCH_MODE -eq 'failed') { return 'Error type 3' }
        'Status: ok'
        if($env:TEST_LAUNCH_MODE -eq 'warm') { 'LaunchState: WARM' } else { 'LaunchState: COLD' }
        return
      }
      if($cmd -like '*pidof*') {
        $global:polls++
        if($env:TEST_LAUNCH_MODE -eq 'replaced' -and $global:polls -gt 2) { return '220' }
        return '110'
      }
      if($cmd -like '*dumpsys*') {
        if($cmd -like '*grep*') { return 'FOREGROUND' }
        return "topResumedActivity= $pkg/com.accountbook.probe.BillActivity"
      }
      throw 'Unexpected operation'
    }
    & $env:TEST_LAUNCH_SCRIPT -Adb TestAdb ${requireCold ? "-RequireCold" : ""}
  `,
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        TEST_LAUNCH_SCRIPT: script,
        TEST_LAUNCH_MODE: mode,
      },
    },
  );
}
for (const [mode, cold, success, marker] of [
  ["icon", false, true, /COLD/],
  ["replaced", false, false, /process changed/i],
  ["failed", false, false, /launch failed/i],
  ["warm", false, true, /WARM/],
  ["warm", true, false, /not a cold launch/i],
]) {
  test(
    `scenario launcher: ${mode}, require cold = ${cold}`,
    { skip: unavailable && "requires PowerShell" },
    () => {
      const result = check(mode, cold);
      assert.equal(result.status === 0, success, result.stdout + result.stderr);
      assert.match(result.stdout + result.stderr, marker);
    },
  );
}
