param([Parameter(Mandatory=$true)][string]$JavaHome, [Parameter(Mandatory=$true)][string]$GradleCache,
  [switch]$KbDisplayAcceptance, [switch]$TossPaymentReplay, [switch]$SyntheticQwenReplay, [string]$JsonJar)
$ErrorActionPreference = 'Stop'
if (@($KbDisplayAcceptance, $TossPaymentReplay, $SyntheticQwenReplay | Where-Object {$_}).Count -gt 1) { throw 'Select one optional scenario.' }
# Reuse the installed Android compiler; never download or inspect device notifications.
$modules = Join-Path $GradleCache 'caches/modules-2/files-2.1'
$coordinates = @('org.jetbrains.kotlin/kotlin-compiler-embeddable/2.1.20', 'org.jetbrains.kotlin/kotlin-stdlib/2.1.20', 'org.jetbrains.kotlin/kotlin-script-runtime/2.1.20', 'org.jetbrains.kotlin/kotlin-reflect/2.1.20', 'org.jetbrains/annotations/13.0', 'org.jetbrains.intellij.deps/trove4j/1.0.20200330', 'org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm/1.8.0')
$jars = @($coordinates | ForEach-Object { Get-ChildItem -LiteralPath (Join-Path $modules $_) -Recurse -Filter '*.jar' | Select-Object -ExpandProperty FullName })
if ($JsonJar) {
  $jars += (Resolve-Path -LiteralPath $JsonJar).Path
} else {
  $jars += Get-ChildItem -LiteralPath (Join-Path $modules 'org.json/json/20180813') -Recurse -Filter '*.jar' | Select-Object -ExpandProperty FullName
}
$classpath = $jars -join ';'
$root = Split-Path $PSScriptRoot -Parent
$output = Join-Path $root 'dist/native-tests'
New-Item -ItemType Directory -Force -Path $output | Out-Null
$sources = @(Get-ChildItem -LiteralPath (Join-Path $root 'modules/notification-access/android/src/main/java/com/accountbook/notificationaccess') -Filter '*.kt' | Where-Object { $_.Name -in @('CaptureEngine.kt','CaptureEvent.kt','CashNotificationParser.kt','CaptureSourcePolicy.kt','FinancialNotificationParser.kt','NotificationSourceParser.kt','NotificationClock.kt','BackgroundCaptureGate.kt','BackgroundCaptureSession.kt','BackgroundNotificationEngine.kt') } | Select-Object -ExpandProperty FullName)
$sources += Join-Path $root 'modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/FinancialMessageParser.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/SyntheticQwenEvidence.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/BillCalendar.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/test/kotlin/BillCalendarTest.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/CardBillParser.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/test/kotlin/CardBillParserTest.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/test/kotlin/CaptureBehaviorTest.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/test/kotlin/CaptureDeliveryTest.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/test/kotlin/FinancialFormatsTest.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/test/kotlin/FinancialMessageFormatsTest.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/test/kotlin/BackgroundCaptureTest.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/main/java/com/accountbook/notificationaccess/BackgroundHttpsTransport.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/test/kotlin/BackgroundTransportTest.kt'
$sources += Join-Path $root 'modules/notification-access/android/src/test/kotlin/SyntheticQwenLedgerTest.kt'
if ($KbDisplayAcceptance) {
  $sources += Join-Path $root 'modules/notification-access/android/src/test/kotlin/KbDisplayAcceptance.kt'
}
if ($TossPaymentReplay) {
  $sources += Join-Path $root 'modules/notification-access/android/src/test/kotlin/TossPaymentReplay.kt'
}
& (Join-Path $JavaHome 'bin/java.exe') -cp $classpath org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -classpath $classpath -d $output @sources
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
if ($TossPaymentReplay) {
  & (Join-Path $JavaHome 'bin/java.exe') -cp "$output;$classpath" com.accountbook.notificationaccess.TossPaymentReplay (Join-Path $output 'toss-payment-replay.json')
  exit $LASTEXITCODE
}
if ($SyntheticQwenReplay) {
  & (Join-Path $JavaHome 'bin/java.exe') -cp "$output;$classpath" com.accountbook.notificationaccess.SyntheticQwenLedgerReplay (Join-Path $output 'qwen-ledger-event.json')
  exit $LASTEXITCODE
}
$entry = if ($KbDisplayAcceptance) { 'com.accountbook.notificationaccess.KbDisplayAcceptance' } else { 'com.accountbook.notificationaccess.CaptureBehaviorTestKt' }
& (Join-Path $JavaHome 'bin/java.exe') -cp "$output;$classpath" $entry
exit $LASTEXITCODE
