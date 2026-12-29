#requires -Version 7.3
param(
  [string]$Profile = 'full',
  [string[]]$Scripts = @(),
  [string]$VaultName = 'codex-home-qa',
  [Parameter(Mandatory=$true)][string]$VaultPath,
  [string]$Track = 'architecture',
  [string]$OutputDirectory,
  [string]$BuildDirectory = (Split-Path -Parent $PSScriptRoot),
  $ParentLease,
  [int]$TimeoutSec = 180,
  [switch]$AllowSkipped,
  [switch]$ContinueOnError,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'track-lib.ps1')
. (Join-Path $PSScriptRoot 'session-lib.ps1')
. (Join-Path $PSScriptRoot 'suite-lib.ps1')
$manifest = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'journeys.json') | ConvertFrom-Json
$plan = @(Get-QaSuitePlan -Manifest $manifest -Profile $Profile -Scripts $Scripts)
if ($DryRun) { $plan | Select-Object file, kind, minimumAssertions, requiresVisible | ConvertTo-Json -Depth 5; return }
$VaultPath = Assert-QaVaultPath -VaultPath $VaultPath
if (-not $OutputDirectory) {
  $OutputDirectory = Join-Path (Get-EvidenceRootDefault) ((Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,6))
}
$OutputDirectory = Assert-QaVaultPath -VaultPath $OutputDirectory
$invoke = Join-Path $PSScriptRoot 'Invoke-QaObsidian.ps1'
$null = & $invoke -Command version -VaultName $VaultName -VaultPath $VaultPath
$lease = $null
if ($ParentLease) { Assert-QaParentLease $ParentLease $VaultPath }
else { $lease = Enter-QaLease -VaultPath $VaultPath -OwnerLabel 'Run-QaSuite.ps1' -Track $Track }
$report = [ordered]@{
  status = 'running'; profile = $Profile; vault = $VaultName; vaultPath = $VaultPath
  started = (Get-Date).ToString('o'); finished = $null; build = $null
  acceptance = $null; acceptanceFinal = $null; releaseReady = $false
  planned = @($plan | ForEach-Object file); results = @(); assertions = 0; skipped = @(); error = $null
}
try {
  New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
  $report.acceptance = Get-QaAcceptanceState -BuildDirectory $BuildDirectory -VaultPath $VaultPath
  $report.build = Get-BuildFingerprint -VaultPath $VaultPath
  if (-not $report.build) { throw 'No deployed build fingerprint. Build and deploy before running the suite.' }
  if (@($plan | Where-Object requiresVisible).Count) {
    $state = Invoke-QaEval -Code '(()=>{const w=require("@electron/remote").getCurrentWindow();return {visible:w.isVisible(),minimized:w.isMinimized()};})()' -Label visibility -VaultName $VaultName -VaultPath $VaultPath -TimeoutSec $TimeoutSec
    if (-not $state.Value.visible -or $state.Value.minimized) { throw 'Selected capture requires a visible background window. Leave the QA window unminimized, or select another profile.' }
  }
  $null = & $invoke -Command 'dev:errors' -VaultName $VaultName -VaultPath $VaultPath -Arguments clear
  foreach ($entry in $plan) {
    Write-Host "[suite] $($entry.file)"
    $step = [ordered]@{script=$entry.file;status='running';passed=0;skipped=@();access=$null;durationSeconds=0;error=$null}
    $timer = [System.Diagnostics.Stopwatch]::StartNew()
    try {
      $params = @{BuildDirectory=$BuildDirectory;VaultName=$VaultName;VaultPath=$VaultPath;Track=$Track;OutputDirectory=$OutputDirectory;CaptureRoot=$OutputDirectory;TimeoutSec=$TimeoutSec;NoLease=$true;StrictBuild=$true;PreScript='instrument-home.js'}
      $null = & (Join-Path $PSScriptRoot 'Run-QaScript.ps1') @params -Script $entry.file
      $result = Get-Content -Raw -LiteralPath (Join-Path $OutputDirectory ($entry.file + '.result.json')) | ConvertFrom-Json
      Assert-QaJourneyResult -Entry $entry -Result $result
      $accessPath = Join-Path $OutputDirectory ($entry.file + '.access.json')
      if (-not (Test-Path -LiteralPath $accessPath)) { throw "$($entry.file): missing access evidence (.access.json)" }
      $access = Get-Content -Raw -LiteralPath $accessPath | ConvertFrom-Json
      $step.access = $access
      Assert-QaAccessResult -Result $access
      $step.passed = if ($result.passed -is [bool]) { @($result.results).Count } elseif ($null -ne $result.passed) { $result.passed } elseif ($result.checks) { @($result.checks).Count } else { 0 }
      $step.skipped = @($result.skipped | Where-Object { $null -ne $_ })
      $report.assertions += $step.passed
      $report.skipped += $step.skipped
      $errors = (& $invoke -Command 'dev:errors' -VaultName $VaultName -VaultPath $VaultPath | Out-String).Trim()
      $errors | Set-Content -LiteralPath (Join-Path $OutputDirectory ($entry.file + '.errors.txt')) -Encoding utf8
      if ($errors -ne 'No errors captured.') { throw "$($entry.file): error buffer is not empty: $errors" }
      $step.status = 'passed'
    } catch {
      $step.status = 'failed'; $step.error = $_.Exception.Message
      if (-not $ContinueOnError) { throw }
    } finally {
      $timer.Stop(); $step.durationSeconds = [math]::Round($timer.Elapsed.TotalSeconds,2)
      $report.results += [pscustomobject]$step
    }
  }
  if ($ContinueOnError) {
    $failed = @($report.results | Where-Object status -eq 'failed')
    if ($failed.Count) { $report.error = ($failed | ForEach-Object { $_.script + ': ' + $_.error }) -join '；' }
  }
  $report.status = Get-QaSuiteOutcome -Results $report.results
} catch {
  $report.status = 'failed'; $report.error = $_.Exception.Message
} finally {
  try {
    try {
      $null = & (Join-Path $PSScriptRoot 'Run-QaScript.ps1') -Script 'reset-state.js' -BuildDirectory $BuildDirectory -VaultName $VaultName -VaultPath $VaultPath -OutputDirectory $OutputDirectory -NoLease -TimeoutSec $TimeoutSec
    } catch {
      $report.status = 'failed'; $report.error = "$($report.error) Cleanup: $($_.Exception.Message)"
    }
    if ($report.acceptance) {
      try {
        $report.acceptanceFinal = Get-QaAcceptanceState -BuildDirectory $BuildDirectory -VaultPath $VaultPath
        Assert-QaAcceptanceUnchanged -Before $report.acceptance -After $report.acceptanceFinal
      } catch { $report.status = 'failed'; $report.error = "$($report.error) $($_.Exception.Message)" }
    }
    $report.releaseReady = $report.status -eq 'passed' -and $report.skipped.Count -eq 0
    $report.finished = (Get-Date).ToString('o')
    $report | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath (Join-Path $OutputDirectory 'suite.json') -Encoding utf8
  } finally {
    Exit-QaLease -Lease $lease
  }
}
Write-Host "[suite] $($report.status): $($report.results.Count)/$($plan.Count) scripts, $($report.assertions) assertions; $OutputDirectory"
if ($report.status -eq 'failed') { throw $report.error }
if ($report.status -eq 'passed_with_skips') {
  if (-not $AllowSkipped) { throw "验收包含 $($report.skipped.Count) 项跳过，未满足发布条件。仅调查时可加 -AllowSkipped，证据仍标记 passed_with_skips。" }
  Write-Warning "验收包含 $($report.skipped.Count) 项跳过，releaseReady=false。"
}
