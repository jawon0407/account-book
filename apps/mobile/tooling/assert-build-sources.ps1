function Assert-BuildSources {
  param([string]$Root, [string[]]$TrackedFiles)
  $base = [IO.Path]::GetFullPath($Root).TrimEnd('\','/')
  $expected = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
  foreach ($path in $TrackedFiles) { [void]$expected.Add($path.Replace('\','/')) }
  $ignored = @('node_modules','dist','build','output','.expo','.gradle','.cxx','.impeccable')
  function Visit-BuildDirectory([string]$Directory) {
    foreach ($item in Get-ChildItem -LiteralPath $Directory -Force) {
      if ($item.Name -in $ignored -or $item.Name -like '*.tsbuildinfo') { continue }
      $relative = $item.FullName.Substring($base.Length + 1).Replace('\','/')
      if ($relative -eq 'apps/mobile/android') { continue } # Expo prebuilt project, checked separately.
      # OneDrive placeholders also carry ReparsePoint; they are not path redirections.
      if ($item.LinkType -in @('SymbolicLink','Junction')) { throw "Linked build source: $relative" }
      if ($item.PSIsContainer) { Visit-BuildDirectory $item.FullName }
      elseif (-not $expected.Contains($relative)) { throw "Unmanaged build source: $relative. Recreate the snapshot or explicitly reconcile the source manifest." }
    }
  }
  foreach ($scope in @('apps/mobile','packages/contracts')) {
    $directory = Join-Path $base $scope
    if (Test-Path -LiteralPath $directory) { Visit-BuildDirectory $directory }
  }
}
