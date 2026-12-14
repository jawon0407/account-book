param([ValidateSet('start', 'stop', 'check')][string]$Action = 'start')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
Set-Location -LiteralPath $root
try {
    # Use the project's exact Node version; never install or change global tools.
    $stableNode = Join-Path $root 'output/mobile-local/runtime/node.exe'
    $candidates = @($stableNode, (Join-Path $env:LOCALAPPDATA 'account-book-android/node/node.exe'),
        (Join-Path $env:LOCALAPPDATA 'Temp/codex-node-v22.15.1-win-x64/node.exe'))
    if ($env:USERPROFILE) {
        $local = Join-Path $env:USERPROFILE 'AppData/Local'
        $candidates += (Join-Path $local 'account-book-android/node/node.exe')
        $candidates += (Join-Path $local 'Temp/codex-node-v22.15.1-win-x64/node.exe')
    }
    $onPath = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($onPath) { $candidates += $onPath.Source }
    $node = $null
    foreach ($candidate in $candidates) {
        if ((Test-Path -LiteralPath $candidate) -and ((& $candidate --version) -eq 'v22.15.1')) {
            $node = $candidate; break
        }
    }
    if (-not $node) { throw 'Node 22.15.1 is missing. See docs/guides/mobile-local-launcher.ko.md.' }
    # Retain the already-installed runtime inside ignored output; no download or install.
    if ($node -ne $stableNode) {
        New-Item -ItemType Directory -Path (Split-Path -Parent $stableNode) -Force | Out-Null
        Copy-Item -LiteralPath $node -Destination $stableNode -Force
        $node = $stableNode
    }
    $env:PATH = (Split-Path -Parent $node) + ';' + $env:PATH
    & $node --import tsx (Join-Path $PSScriptRoot 'run.mjs') $Action
    exit $LASTEXITCODE
} catch {
    Write-Host ('Launcher error: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
