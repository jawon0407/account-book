# Run on a host without ADB or a phone. This replaces only the device command boundary.
$ErrorActionPreference = 'Stop'
$runner = Join-Path $PSScriptRoot '../post-synthetic-notification.ps1'
$sha = 'a' * 64
$package = 'com.accountbook.dev.qwenscenario'
$expectedListener = "$package/com.accountbook.notificationaccess.NotificationAccessService"
$fixtureDevice = @{
  posts = [Collections.Generic.List[string]]::new()
  installed = 'package:/data/app/~~synthetic==/com.accountbook.dev.qwenscenario-fake_1==/base.apk'
  installedSha = $sha
  listeners = $expectedListener
  user = '0'
}

function Invoke-FakeQwenAdb {
  $global:LASTEXITCODE = 0
  if ($args[0] -ne '-s' -or $args[1] -ne 'synthetic-device' -or $args[2] -ne 'shell') { throw 'Unexpected target' }
  switch -Regex ($args[3..($args.Count - 1)] -join ' ') {
    '^am get-current-user$' { $fixtureDevice.user; return }
    '^pm path --user 0 com\.accountbook\.dev\.qwenscenario$' {
      $fixtureDevice.installed
      return
    }
    '^sha256sum /data/app/' {
      "$($fixtureDevice.installedSha)  fake.apk"
      return
    }
    '^settings --user 0 get secure enabled_notification_listeners$' {
      $fixtureDevice.listeners
      return
    }
    '^cmd notification post -S bigtext ' {
      $fixtureDevice.posts.Add($args[3])
      return
    }
    default { throw 'Unexpected ADB command' }
  }
}

function Invoke-Case([string]$name, [string]$expectedDigest, [bool]$deny = $false) {
  $start = $fixtureDevice.posts.Count
  $failure = $null
  try {
    $arguments = @{ AdbPath = 'Invoke-FakeQwenAdb'; Serial = 'synthetic-device'; Case = $name }
    if ($expectedDigest) { $arguments.QwenApkSha256 = $expectedDigest }
    & $runner @arguments | Out-Null
  } catch { $failure = $_ }
  if ($deny) {
    if (!$failure -or $failure.Exception -is [Management.Automation.ParameterBindingException] -or
        $fixtureDevice.posts.Count -ne $start) { throw "Expected guarded rejection without a post: $name" }
  } else {
    if ($failure) { throw $failure }
    if ($fixtureDevice.posts.Count -ne ($start + 1)) { throw "Expected one synthetic post: $name" }
  }
}

Invoke-Case 'qwen-rule' $sha
if (!$fixtureDevice.posts[0].Contains("'출금 4,900원' 'account-book-test-kb-layout-C01'")) { throw 'Known KB fixture changed' }
Invoke-Case 'qwen-out' $sha
if (!$fixtureDevice.posts[1].Contains("'거래 완료' 'account-book-test-bank-transfer") -or
    !$fixtureDevice.posts[1].Contains("거래상대: 모의하늘상점`n수수료: 90원`n거래금액: 2,340원") -or
    !$fixtureDevice.posts[1].Contains("거래구분: 출금`n잔액: 93,000원")) { throw 'Outflow did not use ordinary evidence route' }
Invoke-Case 'qwen-in' $sha
if (!$fixtureDevice.posts[2].Contains("처리금액: 6,730원`n입출금구분: 입금") -or
    !$fixtureDevice.posts[2].Contains('거래처: 모의가람서점')) { throw 'Inflow alias fixture changed' }
Invoke-Case 'qwen-conflict' $sha
if (!$fixtureDevice.posts[3].Contains("거래금액: 2,340원`n처리금액: 90원")) { throw 'Conflicting amount fixture changed' }
Invoke-Case 'qwen-pending' $sha
if (!$fixtureDevice.posts[4].Contains('처리상태: 예정')) { throw 'Pending case fixture changed' }
Invoke-Case 'qwen-cancelled' $sha
if (!$fixtureDevice.posts[5].Contains('처리상태: 승인 취소')) { throw 'Cancelled case fixture changed' }
Invoke-Case 'qwen-ad' $sha
if (!$fixtureDevice.posts[6].Contains("'거래 완료'") -or !$fixtureDevice.posts[6].Contains('처리상태: 광고')) { throw 'Advertisement fixture changed' }

Invoke-Case 'qwen-out' '' $true
Invoke-Case 'qwen-out' ('b' * 64) $true
$fixtureDevice.installed = 'package:/sdcard/download/base.apk'
Invoke-Case 'qwen-out' $sha $true
$fixtureDevice.installed = 'package:/data/app/~~synthetic==/com.accountbook.dev.qwenscenario-fake_1==/base.apk'
$fixtureDevice.listeners = 'null'
Invoke-Case 'qwen-out' $sha $true
$fixtureDevice.listeners = "$expectedListener" + ':com.accountbook.dev.kbpilot/com.accountbook.notificationaccess.NotificationAccessService'
Invoke-Case 'qwen-out' $sha $true
$fixtureDevice.listeners = "$expectedListener" + ':com.accountbook.mobile.another.fixture/example.Listener'
Invoke-Case 'qwen-out' $sha $true
$fixtureDevice.listeners = $expectedListener.ToUpperInvariant()
Invoke-Case 'qwen-out' $sha $true
$fixtureDevice.listeners = $expectedListener
$fixtureDevice.user = '10'
Invoke-Case 'qwen-out' $sha $true
$fixtureDevice.user = '0'
$fixtureDevice.installed = 'package:/data/app/~~synthetic==/com.accountbook.dev.qwenscenario-fake_1==;/base.apk'
Invoke-Case 'qwen-out' $sha $true
'PASS: 7 closed synthetic cases plus digest, package-path, Android user and listener guards'
