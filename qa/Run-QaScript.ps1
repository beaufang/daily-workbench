#requires -Version 7.3
param(
  [Parameter(Mandatory=$true)][string]$Script,
  [string]$PreScript,
  [Parameter(Mandatory=$true)][string]$VaultName,
  [Parameter(Mandatory=$true)][string]$VaultPath,
  [string]$ScriptRoot,
  [string]$BuildDirectory = (Split-Path -Parent $PSScriptRoot),
  [string]$OutputDirectory,
  [string]$CaptureRoot,
  [int]$TimeoutSec = 180,
  [int]$LeaseTtlMinutes = 30,
  [switch]$KeepTabs,
  [switch]$Foreground,
  [switch]$NoReset,
  [switch]$NoLease,
  [switch]$Force,
  [string]$Track,
  [string]$EvidenceRoot,
  [switch]$StrictBuild
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'session-lib.ps1')
. (Join-Path $PSScriptRoot 'track-lib.ps1')

$VaultPath = Assert-QaVaultPath -VaultPath $VaultPath
$qaDirectory = if ($ScriptRoot) { $ScriptRoot } else { $PSScriptRoot }
$qaNormalizedRoot = Resolve-QaFullPath -Path $qaDirectory
$qaNormalizedScript = Resolve-QaFullPath -Path (Join-Path $qaDirectory $Script)
$qaComparison = if ([System.IO.Path]::DirectorySeparatorChar -eq '\') { [System.StringComparison]::OrdinalIgnoreCase } else { [System.StringComparison]::Ordinal }
if (-not $qaNormalizedScript.StartsWith($qaNormalizedRoot + '/', $qaComparison)) { throw 'Script must remain in the QA script directory' }
if (-not (Test-Path -LiteralPath $qaNormalizedScript -PathType Leaf)) { throw "QA script not found: $qaNormalizedScript" }
if ([System.IO.Path]::GetExtension($qaNormalizedScript) -ne '.js') { throw 'QA script must be a JavaScript file' }
$qaNormalizedPreScript = $null
if ($PreScript) {
  $qaNormalizedPreScript = Resolve-QaFullPath -Path (Join-Path $qaDirectory $PreScript)
  if (-not $qaNormalizedPreScript.StartsWith($qaNormalizedRoot + '/', $qaComparison)) { throw 'PreScript must remain in the QA script directory' }
  if (-not (Test-Path -LiteralPath $qaNormalizedPreScript -PathType Leaf)) { throw "QA PreScript not found: $qaNormalizedPreScript" }
  if ([System.IO.Path]::GetExtension($qaNormalizedPreScript) -ne '.js') { throw 'QA PreScript must be a JavaScript file' }
}
$qaManifestPath = Join-Path $PSScriptRoot 'journeys.json'
if (Test-Path -LiteralPath $qaManifestPath) {
  $qaManifest = Get-Content -Raw -LiteralPath $qaManifestPath | ConvertFrom-Json
  if ($qaManifest.scripts | Where-Object { $_.file -eq $Script -and $_.kind -eq 'retired' }) { throw "QA script is retired: $Script（见 qa/journeys.json）" }
  if ($PreScript -and ($qaManifest.scripts | Where-Object { $_.file -eq $PreScript -and $_.kind -eq 'retired' })) { throw "QA script is retired: $PreScript（见 qa/journeys.json）" }
}

if (-not $EvidenceRoot) { $EvidenceRoot = Get-EvidenceRootDefault }
if (-not $OutputDirectory -and $Track) { $OutputDirectory = Join-Path $EvidenceRoot $Track }
if ($OutputDirectory) { $OutputDirectory = Assert-QaVaultPath -VaultPath $OutputDirectory }
if (-not $CaptureRoot) { $CaptureRoot = if ($OutputDirectory) { $OutputDirectory } else { $EvidenceRoot } }
$CaptureRoot = Assert-QaVaultPath -VaultPath $CaptureRoot

$qaGuardPath = (Join-Path $PSScriptRoot 'qa-window-guard.js').Replace('\', '/') | ConvertTo-Json -Compress
$qaRuntimePath = (Join-Path $PSScriptRoot 'qa-runtime.js').Replace('\', '/') | ConvertTo-Json -Compress
$qaShellPath = (Join-Path $PSScriptRoot 'qa-shell.js').Replace('\', '/') | ConvertTo-Json -Compress
$qaResetPath = (Join-Path $PSScriptRoot 'reset-state.js').Replace('\', '/')
$qaCleanupPath = (Join-Path $PSScriptRoot 'close-tabs.js').Replace('\', '/')
$qaVaultJson = $VaultPath | ConvertTo-Json -Compress
$qaCaptureJson = $CaptureRoot | ConvertTo-Json -Compress
$qaSessionId = [guid]::NewGuid().ToString('n') | ConvertTo-Json -Compress
$qaGuardInject = if ($Foreground) { '' } else { 'eval(require("fs").readFileSync(' + $qaGuardPath + ',"utf8"));' }
if ($Foreground) { Write-Warning '-Foreground 允许脚本提前台；仅在用户已明确授权时使用。' }

function New-QaCode {
  param([string]$Body)
  $setup = 'if(typeof activeDocument!=="undefined"&&activeDocument!==document){try{activeWindow=window;activeDocument=document;}catch(error){}}' +
    'globalThis.qaExpectedVault=' + $qaVaultJson + ';globalThis.qaCaptureRoot=' + $qaCaptureJson + ';globalThis.qaScriptRoot=' + ($qaNormalizedRoot | ConvertTo-Json -Compress) + ';' +
    'eval(require("fs").readFileSync(' + $qaRuntimePath + ',"utf8")).begin(' + $qaSessionId + ');' +
    'eval(require("fs").readFileSync(' + $qaShellPath + ',"utf8"));'
  return 'eval((function(){' + $setup + $qaGuardInject + $Body + '})())'
}
function New-QaFileCode {
  param([string]$Path)
  return (New-QaCode -Body ('return require("fs").readFileSync(' + ($Path | ConvertTo-Json -Compress) + ',"utf8");'))
}

$qaPhases = New-Object System.Collections.Generic.List[object]
function Invoke-QaStep {
  param([string]$Label, [string]$Code, [int]$Seconds = $TimeoutSec)
  $started = (Get-Date).ToUniversalTime().ToString('o')
  try {
    $response = Invoke-QaEval -Code $Code -Label $Label -VaultName $VaultName -VaultPath $VaultPath -TimeoutSec $Seconds
    $qaPhases.Add([ordered]@{ phase = $Label; startedAt = $started; status = 'passed'; value = $response.Value; raw = $response.Output })
    return $response
  } catch {
    $qaPhases.Add([ordered]@{ phase = $Label; startedAt = $started; status = 'failed'; error = $_.Exception.Message; raw = $_.Exception.Data['QaOutput'] })
    throw
  }
}

$qaLease = $null
$qaFailure = $null
$qaRawResult = ''
$qaValue = $null
$qaArtifactState = $null
$qaAcceptanceState = $null
$qaAcceptanceFinal = $null
try {
  if (-not $NoLease) { $qaLease = Enter-QaLease -VaultPath $VaultPath -OwnerLabel $Script -Track $Track -LeaseTtlMinutes $LeaseTtlMinutes -Force:$Force }
  $qaHead = (& git -C $BuildDirectory rev-parse HEAD 2>$null | Out-String).Trim()
  $qaFingerprint = Test-QaBuildFingerprint -VaultPath $VaultPath -Track $Track -HeadCommit $qaHead -RequireFingerprint:$StrictBuild
  $qaArtifactState = Test-QaArtifactMatch -BuildDirectory $BuildDirectory -VaultPath $VaultPath
  foreach ($finding in @($qaFingerprint.Findings) + @($qaArtifactState.Findings)) {
    if ($StrictBuild) { throw $finding }
    Write-Warning $finding
  }
  if ($StrictBuild) { $qaAcceptanceState = Get-QaAcceptanceState -BuildDirectory $BuildDirectory -VaultPath $VaultPath }
  if (-not $NoReset) { $null = Invoke-QaStep -Label 'reset' -Code (New-QaFileCode -Path $qaResetPath) }
  if ($qaNormalizedPreScript) { $null = Invoke-QaStep -Label $PreScript -Code (New-QaFileCode -Path $qaNormalizedPreScript) }
  $qaResult = Invoke-QaStep -Label $Script -Code (New-QaFileCode -Path $qaNormalizedScript)
  $qaRawResult = $qaResult.Output
  $qaValue = $qaResult.Value
} catch {
  $qaFailure = $_
  if ($_.Exception.Data.Contains('QaOutput')) { $qaRawResult = [string]$_.Exception.Data['QaOutput'] }
} finally {
  if ($qaPhases.Count -gt 0) {
    $qaTeardownStarted = (Get-Date).ToUniversalTime().ToString('o')
    try {
      $qaTeardownBody = 'return (async()=>{const access=window.qaHomeAccess?window.qaHomeAccess.summary():null;let closeTabs=null,restore=null,closeTabsError=null,restoreError=null;'
      if (-not $KeepTabs) { $qaTeardownBody += 'try{closeTabs=await eval(require("fs").readFileSync(' + ($qaCleanupPath | ConvertTo-Json -Compress) + ',"utf8")); }catch(error){closeTabsError=error.message;}' }
      $qaTeardownBody += 'try{restore=await eval(require("fs").readFileSync(' + $qaRuntimePath + ',"utf8")).restore(); }catch(error){restoreError=error.message;}'
      $qaTeardownBody += 'return {access,closeTabs,restore,closeTabsError,restoreError};})()'
      $qaTeardown = Invoke-QaEval -Code (New-QaCode -Body $qaTeardownBody) -Label 'teardown' -VaultName $VaultName -VaultPath $VaultPath -TimeoutSec ([Math]::Min($TimeoutSec, 30))
      $qaPhases.Add([ordered]@{ phase = 'access'; startedAt = $qaTeardownStarted; status = 'passed'; value = $qaTeardown.Value.access; raw = $qaTeardown.Output })
      if (-not $KeepTabs) { $qaPhases.Add([ordered]@{ phase = 'close-tabs'; startedAt = $qaTeardownStarted; status = 'passed'; value = $qaTeardown.Value.closeTabs; raw = $qaTeardown.Output }) }
      $qaPhases.Add([ordered]@{ phase = 'restore-window'; startedAt = $qaTeardownStarted; status = 'passed'; value = $qaTeardown.Value.restore; raw = $qaTeardown.Output })
      if ($OutputDirectory -and $qaTeardown.Value.access) {
        $qaTeardown.Value.access | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $OutputDirectory ($Script + '.access.json')) -Encoding utf8
      }
      if ($qaTeardown.Value.closeTabsError) { throw "close-tabs: $($qaTeardown.Value.closeTabsError)" }
      if ($qaTeardown.Value.restoreError) { throw "restore-window: $($qaTeardown.Value.restoreError)" }
    } catch {
      $qaPhases.Add([ordered]@{ phase = 'teardown'; startedAt = $qaTeardownStarted; status = 'failed'; error = $_.Exception.Message; raw = [string]$_.Exception.Data['QaOutput'] })
      if (-not $qaFailure) { $qaFailure = $_ } else { Write-Warning $_.Exception.Message }
    }
  }
  if ($qaAcceptanceState) {
    try {
      $qaAcceptanceFinal = Get-QaAcceptanceState -BuildDirectory $BuildDirectory -VaultPath $VaultPath
      Assert-QaAcceptanceUnchanged -Before $qaAcceptanceState -After $qaAcceptanceFinal
    } catch { if (-not $qaFailure) { $qaFailure = $_ } else { Write-Warning $_.Exception.Message } }
  }
  try { Exit-QaLease -Lease $qaLease }
  catch { if (-not $qaFailure) { $qaFailure = $_ } else { Write-Warning $_.Exception.Message } }
}

if ($OutputDirectory) {
  New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
  $qaBase = Join-Path $OutputDirectory $Script
  $qaRawResult | Set-Content -LiteralPath ($qaBase + '.result.txt') -Encoding utf8
  if (-not $qaFailure) {
    $qaValue | ConvertTo-Json -Depth 40 | Set-Content -LiteralPath ($qaBase + '.result.json') -Encoding utf8
    Remove-Item -LiteralPath ($qaBase + '.failure.json') -Force -ErrorAction SilentlyContinue
  } else {
    @{ script = $Script; error = $qaFailure.Exception.Message; phases = @($qaPhases.ToArray()) } |
      ConvertTo-Json -Depth 40 | Set-Content -LiteralPath ($qaBase + '.failure.json') -Encoding utf8
    Remove-Item -LiteralPath ($qaBase + '.result.json') -Force -ErrorAction SilentlyContinue
  }
  @{ script = $Script; vault = $VaultName; vaultPath = $VaultPath; captureRoot = $CaptureRoot; artifacts = $qaArtifactState; acceptance = $qaAcceptanceState; acceptanceFinal = $qaAcceptanceFinal; phases = @($qaPhases.ToArray()) } |
    ConvertTo-Json -Depth 40 | Set-Content -LiteralPath ($qaBase + '.session.json') -Encoding utf8
  Write-Host "[qa] 原始结果：$qaBase.result.txt"
}
if ($qaFailure) { throw $qaFailure }
$qaRawResult
