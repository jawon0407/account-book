param(
    [Parameter(Mandatory=$true)][string]$SnapshotRoot,
    [Parameter(Mandatory=$true)][string]$ToolsRoot,
    [Parameter(Mandatory=$true)][string]$NodeDirectory,
    [switch]$BackgroundCapture,
    [switch]$ReminderProbe,
    [switch]$ReminderScenario,
    [switch]$KbPilot,
    [string]$ProbeCaCertificate
)
$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$snapshot = [IO.Path]::GetFullPath($SnapshotRoot).TrimEnd('\', '/')
$tools = [IO.Path]::GetFullPath($ToolsRoot)
# The existing dependency snapshot is disposable build input, never the Git checkout.
if ($snapshot -eq $repo -or $snapshot.StartsWith($repo + '\') -or
    (Test-Path -LiteralPath (Join-Path $snapshot '.git')) -or
    $snapshot.Length -gt 30 -or $snapshot -notmatch '^[A-Za-z]:\\[\x20-\x7e]+$') {
    throw 'Use an existing short ASCII build snapshot outside the Git checkout (maximum 30 characters).'
}
foreach ($name in @('package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml')) {
    $original = (Get-FileHash -LiteralPath (Join-Path $repo $name) -Algorithm SHA256).Hash
    $copy = (Get-FileHash -LiteralPath (Join-Path $snapshot $name) -Algorithm SHA256).Hash
    if ($original -ne $copy) { throw "Build snapshot dependency drift: $name. Refresh its frozen install first." }
}
$node = Join-Path $NodeDirectory 'node.exe'
if ((& $node --version) -ne 'v22.15.1') { throw 'Node 22.15.1 is required.' }
$java = Get-ChildItem -LiteralPath (Join-Path $tools 'jdk') -Directory |
    Where-Object { $_.Name -like 'jdk-17*' } | Select-Object -First 1
if (-not $java) { throw 'JDK 17 is required.' }
$sdk = Join-Path $tools 'sdk'
if (-not (Test-Path -LiteralPath (Join-Path $sdk 'platform-tools/adb.exe'))) { throw 'Android SDK is missing.' }
$android = Join-Path $snapshot 'apps/mobile/android'
if (-not (Test-Path -LiteralPath (Join-Path $android 'gradlew.bat'))) { throw 'Prebuilt Android project is missing.' }

# Copy only tracked source files; .env, TLS keys, device evidence and dependencies are excluded.
$files = & git -C $repo -c core.quotepath=false ls-files -- apps/mobile packages/contracts
if ($LASTEXITCODE -ne 0) { throw 'Unable to list tracked build sources.' }
. (Join-Path $PSScriptRoot 'assert-build-sources.ps1')
# Refuse stale deleted/renamed inputs and untracked code before copying anything.
# Never recursively delete unknown files in the snapshot to make this check pass.
Assert-BuildSources -Root $repo -TrackedFiles $files
Assert-BuildSources -Root $snapshot -TrackedFiles $files
foreach ($file in $files) {
    if ($file -match '^apps/mobile/android/' -or $file -match '(^|/)(\.env[^/]*|node_modules|dist|output)(/|$)') { continue }
    $source = Join-Path $repo $file
    $target = [IO.Path]::GetFullPath((Join-Path $snapshot $file))
    if (-not $target.StartsWith($snapshot + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Unsafe snapshot target.' }
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "Missing tracked source: $file" }
    New-Item -ItemType Directory -Path (Split-Path -Parent $target) -Force | Out-Null
    Copy-Item -LiteralPath $source -Destination $target -Force
}

$output = Join-Path $repo 'output/android-clean-build'
New-Item -ItemType Directory -Path $output -Force | Out-Null
$env:JAVA_HOME = $java.FullName
$env:ANDROID_HOME = $sdk
# Shortening the project alone is insufficient: React Native headers are inside this cache.
$env:GRADLE_USER_HOME = Join-Path $snapshot '.g'
$env:JAVA_TOOL_OPTIONS = '-Dfile.encoding=UTF-8'
$env:PATH = "$NodeDirectory;$($java.FullName)/bin;$env:PATH"
$env:CI = '1'
$env:EXPO_NO_TELEMETRY = '1'
$env:NODE_ENV = 'development'
$env:EXPO_PUBLIC_API_ORIGIN = 'https://localhost:3000'
# Metro resolves the workspace contract package through its compiled dist/index.js.
# Never bundle an old snapshot's generated schemas alongside current mobile sources.
& $node (Join-Path $snapshot 'node_modules/typescript/bin/tsc') -p (Join-Path $snapshot 'packages/contracts/tsconfig.json')
if ($LASTEXITCODE -ne 0) { throw 'Could not rebuild the mobile API contracts.' }
if ($ReminderProbe -or $ReminderScenario -or $KbPilot) {
    if ($BackgroundCapture -or ($ReminderProbe -and $ReminderScenario) -or ($KbPilot -and ($ReminderProbe -or $ReminderScenario))) { throw 'Choose a single isolated debug variant.' }
    if (!$ProbeCaCertificate) { throw 'Pass the public test CA PEM (never its private key).' }
    $caText = Get-Content -Raw -LiteralPath $ProbeCaCertificate
    if ($caText -cnotmatch '\A\s*-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----\s*\z') { throw 'Expected exactly one public certificate.' }
    & $node -e "const {X509Certificate:X}=require('node:crypto'),fs=require('node:fs');const [leaf,ca]=process.argv.slice(1).map(p=>new X(fs.readFileSync(p)));process.exit(leaf.checkHost('localhost')&&ca.ca&&leaf.verify(ca.publicKey)?0:1)" (Join-Path $repo 'apps/web/certificates/localhost.pem') $ProbeCaCertificate
    if ($LASTEXITCODE -ne 0) { throw 'Probe CA does not sign the local HTTPS certificate.' }
    $raw = Join-Path $android 'build/reminderProbeRes/raw'
    New-Item -ItemType Directory -Force -Path $raw | Out-Null
    Copy-Item -LiteralPath $ProbeCaCertificate -Destination (Join-Path $raw 'probe_ca.pem') -Force
    $env:EXPO_PUBLIC_API_ORIGIN = if ($KbPilot) { 'https://localhost:3420' } else { 'https://localhost:3419' }
    $env:EXPO_NO_DOTENV = '1'
    # Expo export:embed in CI suppresses RN's --reset-cache. Metro's transformer
    # caches the inlined public origin, so variants must not share its temp root.
    $cachePort = ([Uri]$env:EXPO_PUBLIC_API_ORIGIN).Port
    $metroTemp = Join-Path $snapshot ".metro-tmp-$cachePort"
    New-Item -ItemType Directory -Force -Path $metroTemp | Out-Null
    $env:TEMP = $metroTemp
    $env:TMP = $metroTemp
    $env:TMPDIR = $metroTemp
    $env:NODE_ENV = 'production'
    Push-Location -LiteralPath $android
    try {
        # Windows PowerShell 5 treats native stderr (including benign JVM banners)
        # as terminating errors with Stop. Gradle's exit code is authoritative.
        $prior = $ErrorActionPreference
        try {
            $ErrorActionPreference = 'Continue'
            $scenario = if ($ReminderScenario) {'true'} else {'false'}
            $synthetic = if ($KbPilot) { 'false' } else { 'true' }
            $live = if ($KbPilot) { 'true' } else { 'false' }
            $bg = if ($KbPilot -or $ReminderScenario) { 'true' } else { 'false' }
            # Give Metro a fresh worker environment for the selected isolated variant.
            & ./gradlew.bat -I ../tooling/reminder-probe/probe.gradle :app:assembleDebug "-PaccountBookSyntheticCapture=$synthetic" "-PaccountBookLiveCapture=$live" "-PaccountBookKbPilot=$live" "-PaccountBookBackgroundCapture=$bg" "-PaccountBookBillScenario=$scenario" -PreactNativeArchitectures=arm64-v8a --no-daemon --max-workers=2 --console=plain *> (Join-Path $output 'reminder-probe.log')
        } finally { $ErrorActionPreference = $prior }
        if ($LASTEXITCODE -ne 0) {
            Get-Content -LiteralPath (Join-Path $output 'reminder-probe.log') -Tail 32
            throw 'Reminder probe build failed.'
        }
        if ($ReminderScenario) {
            # Fail before copying an APK that can sign in but cannot send synthetic transactions.
            $configPath = Join-Path $snapshot 'apps/mobile/modules/notification-access/android/build/generated/source/buildConfig/debug/com/accountbook/notificationaccess/BuildConfig.java'
            $config = Get-Content -Raw -LiteralPath $configPath
            if (!$config.Contains(('CAPTURE_API_ORIGIN = "{0}";' -f $env:EXPO_PUBLIC_API_ORIGIN)) -or
                !$config.Contains('SYNTHETIC_CAPTURE_ONLY = true;') -or !$config.Contains('BACKGROUND_CAPTURE_ENABLED = true;') -or
                !$config.Contains('LIVE_CAPTURE_ENABLED = false;')) { throw 'Synthetic scenario native capture configuration does not match the isolated app.' }
            $aapt2 = Get-ChildItem -Path (Join-Path $sdk 'build-tools/*/aapt2.exe') | Sort-Object FullName | Select-Object -Last 1
            & $node (Join-Path $PSScriptRoot 'reminder-probe/verify-brand-launch.cjs') $aapt2.FullName 'app/build/outputs/apk/debug/app-debug.apk'
            if ($LASTEXITCODE -ne 0) { throw 'Synthetic launcher does not contain the expected native splash or claims an ordinary auth scheme.' }
        }
        if ($KbPilot) {
            $aapt = Get-ChildItem -Path (Join-Path $sdk 'build-tools/*/aapt.exe') | Sort-Object FullName | Select-Object -Last 1
            & $node (Join-Path $PSScriptRoot 'kb-pilot/inspect.cjs') $aapt.FullName 'app/build/outputs/apk/debug/app-debug.apk' (Join-Path $snapshot 'apps/mobile/modules/notification-access/android/build/generated/source/buildConfig/debug/com/accountbook/notificationaccess/BuildConfig.java')
            if ($LASTEXITCODE -ne 0) { throw 'Pilot package isolation check failed.' }
            Add-Type -AssemblyName System.IO.Compression.FileSystem
            $zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath 'app/build/outputs/apk/debug/app-debug.apk').Path)
            try {
                $entry = $zip.GetEntry('assets/index.android.bundle')
                if (!$entry -or $entry.Length -gt 64MB) { throw 'Missing or oversized pilot JS bundle.' }
                $reader = [IO.StreamReader]::new($entry.Open(),[Text.Encoding]::GetEncoding(28591))
                try { $bundle = $reader.ReadToEnd() } finally { $reader.Dispose() }
                if (!$bundle.Contains('https://localhost:3420') -or $bundle.Contains('https://localhost:3419') -or $bundle.Contains('https://localhost:3000')) { throw 'Stale or shared JS origin in the pilot APK.' }
            } finally { $zip.Dispose() }
        }
        $artifact = if ($KbPilot) {'kb-pilot.apk'} elseif ($ReminderScenario) {'reminder-scenario.apk'} else {'reminder-probe.apk'}
        Copy-Item -LiteralPath 'app/build/outputs/apk/debug/app-debug.apk' -Destination (Join-Path $output $artifact) -Force
    } finally { Pop-Location }
    return
}
# Gradle clean can itself execute stale CMake generated against the previous pnpm
# virtual store. Remove only known generated Android directories in this disposable
# snapshot before asking Gradle to clean/build. Never recurse into another workspace.
$generated = @('build', '.gradle', '.cxx', 'app/build', 'app/.cxx') |
    ForEach-Object { Join-Path $android $_ }
$moduleAndroid = Join-Path $snapshot 'apps/mobile/modules/notification-access/android'
$generated += Join-Path $moduleAndroid 'build'
foreach ($storeName in @('.p', '.p32')) {
 $store = Join-Path $snapshot $storeName
 if (Test-Path -LiteralPath $store) {
    $generated += Get-ChildItem -LiteralPath $store -Directory -Recurse -Force |
        Where-Object { $_.Name -in @('build', '.cxx') -and $_.Parent.Name -eq 'android' } |
        Select-Object -ExpandProperty FullName
 }
}
foreach ($directory in $generated | Sort-Object -Unique) {
    $resolved = [IO.Path]::GetFullPath($directory)
    if (-not $resolved.StartsWith($snapshot + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Unsafe generated directory.' }
    if (Test-Path -LiteralPath $resolved) {
        $item = Get-Item -LiteralPath $resolved -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Refusing a linked generated directory.' }
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
Push-Location -LiteralPath $android
try {
    $background = if ($BackgroundCapture) { 'true' } else { 'false' }
    & ./gradlew.bat clean :app:assembleDebug -PaccountBookSyntheticCapture=true "-PaccountBookBackgroundCapture=$background" -PreactNativeArchitectures=arm64-v8a --no-build-cache --max-workers=2 --console=plain *> (Join-Path $output 'gradle.log')
    if ($LASTEXITCODE -ne 0) {
        Get-Content -LiteralPath (Join-Path $output 'gradle.log') -Tail 45
        throw 'Android clean build failed. See output/android-clean-build/gradle.log.'
    }
    $apk = Join-Path $android 'app/build/outputs/apk/debug/app-debug.apk'
    $destination = Join-Path $output 'account-book-synthetic-arm64.apk'
    Copy-Item -LiteralPath $apk -Destination $destination -Force
    Get-FileHash -LiteralPath $destination -Algorithm SHA256 | Format-List
    Get-Content -LiteralPath (Join-Path $output 'gradle.log') -Tail 8
} finally { Pop-Location }
