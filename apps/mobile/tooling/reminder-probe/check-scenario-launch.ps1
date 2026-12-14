param([Parameter(Mandatory=$true)][string]$Adb, [switch]$RequireCold)
$ErrorActionPreference='Stop'
# Regression: the separate offline APK must survive startup without Expo Dev Launcher.
# Operate only on the dedicated package. Never inspect another app's contents.
$pkg='com.accountbook.dev.reminderscenario'
$intent=@('-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER')
$activity=([string](& $Adb -d shell cmd package resolve-activity --brief @intent -p $pkg | Select-Object -Last 1)).Trim()
if($LASTEXITCODE -ne 0 -or $activity -cne "$pkg/com.accountbook.probe.BillActivity"){throw 'Test package launcher missing'}
# Match a launcher-icon start. In particular never force-stop a just-updated
# process: it may already be restoring its task on this device.
$start=@(& $Adb -d shell am start -W @intent -f 0x10200000 -n $activity)
if($LASTEXITCODE -ne 0 -or !($start -match '^Status:\s*ok\s*$') -or ($start -match '^Error')){throw 'Test launch failed'}
$stateLine=$start | Where-Object {$_ -match '^LaunchState:\s*(COLD|WARM|HOT)\s*$'} | Select-Object -First 1
$state=if ($stateLine) {($stateLine -split ':')[1].Trim()} else {'UNKNOWN'}
if($RequireCold -and $state -ne 'COLD'){throw "Not a cold launch (observed $state)"}
# am start -W has already returned. This sampling cannot detect an earlier
# exit/restart; for update QA also compare package-scoped exit history across
# installation and the first launch. A second cold launch is not a substitute.
function AppProcess {
  $n=([string](& $Adb -d shell pidof -s $pkg)).Trim()
  if($LASTEXITCODE -ne 0 -or $n -notmatch '^[1-9][0-9]*$'){throw 'Test Activity process missing'}
  $n
}
$initial=AppProcess
for($i=0;$i -lt 16;$i++){
  Start-Sleep -Milliseconds 500
  if((AppProcess) -ne $initial){throw 'Test Activity process changed after launch'}
}
# Filter on the handset; do not return other apps' window records.
$focus=& $Adb -d shell "dumpsys window | grep 'mCurrentFocus=' | grep -Fq '$activity' && echo FOREGROUND"
if($LASTEXITCODE -ne 0 -or $focus -ne 'FOREGROUND'){throw 'Test activity not in foreground'}
Write-Output "LaunchState: $state; same process observed for 8s after am start -W returned, launcher activity in foreground."
