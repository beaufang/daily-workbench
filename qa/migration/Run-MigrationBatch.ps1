#requires -Version 7.3

param(
  [Parameter(Mandatory=$true)][string]$Track,
  [Parameter(Mandatory=$true)][string]$Label,
  [string[]]$Scripts = @(),
  [ValidateSet('full','visual','tasks','records','layout','settings')][string]$Profile = 'full',
  [ValidateSet('smoke','share','navigation','batchadd','full')][string]$Android,
  [switch]$EmulateMobile,
  [switch]$NoTheme,
  [string]$EvidenceRoot,
  [string]$ThemeName = 'Minimal',
  [string]$ThemeSource,
  [ValidateSet('auto','on','off')][string]$ParkMouse = 'auto',
  [switch]$SkipCheck,
  [switch]$SkipBuild,
  [switch]$AllowSkipped,
  [switch]$ContinueOnError
)
$ErrorActionPreference = 'Stop'
. (Resolve-Path (Join-Path $PSScriptRoot '../track-lib.ps1')).Path
. (Resolve-Path (Join-Path $PSScriptRoot '../session-lib.ps1')).Path

if ($Label -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$') { throw "Label 只能包含字母、数字、. _ -：$Label" }
$state = Read-TrackState
$entry = Get-TrackEntry -State $state -Slug $Track
if (-not $entry -or $entry.status -ne 'active') { throw "轨道不存在或未激活：$Track" }
if (-not $entry.qaVault) { throw "轨道 $Track 没有分配合成测试库" }
$plugin = (Resolve-QaFullPath -Path $entry.path)
$vaultName = $entry.qaVault
$vaultEntry = Get-QaVaultEntry -State $state -Name $vaultName
if (-not $vaultEntry.path -or -not (Test-Path -LiteralPath $vaultEntry.path -PathType Container)) { throw "合成测试库 $vaultName 未登记或目录不可用" }
$vault = Assert-QaVaultPath -VaultPath $vaultEntry.path
if (-not $EvidenceRoot) { $EvidenceRoot = Get-EvidenceRootDefault }
$evidence = Join-Path (Assert-QaVaultPath -VaultPath $EvidenceRoot) ('migration/' + $Track + '/' + $Label)
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
$log = Join-Path $evidence 'run.log'
$batch = [ordered]@{ tool = 'Run-MigrationBatch'; version = 1; track = $Track; label = $Label; plugin = $plugin; vault = $vaultName; started = (Get-Date).ToString('o'); status = 'failed'; steps = @() }
$sw = [Diagnostics.Stopwatch]::StartNew()
function Log([string]$Text) { $Text | Tee-Object -FilePath $log -Append | Out-Null }
function Step([string]$Name, [scriptblock]$Body) {
  Log "[batch] $Name"
  $at = $sw.Elapsed.TotalSeconds
  try { $value = & $Body; $batch.steps += [ordered]@{ name = $Name; status = 'passed'; seconds = [Math]::Round($sw.Elapsed.TotalSeconds - $at, 1); detail = $value }; return $value }
  catch { $batch.steps += [ordered]@{ name = $Name; status = 'failed'; seconds = [Math]::Round($sw.Elapsed.TotalSeconds - $at, 1); detail = $_.Exception.Message }; throw }
}
$appearanceBackup = $null
$themeInstalled = $false
$themeDir = $null
try {
  Push-Location $plugin
  try {
    $batch.commit = (& git rev-parse HEAD).Trim()
    $batch.branch = (& git rev-parse --abbrev-ref HEAD).Trim()
    $batch.dirty = @(& git status --porcelain).Count
    Log "[batch] track=$Track plugin=$plugin commit=$($batch.commit.Substring(0,7)) dirty=$($batch.dirty) evidence=$evidence"
    if (-not $SkipCheck) { Step 'check' { npm run check 2>&1 | Tee-Object -FilePath (Join-Path $evidence 'check.log') | Select-Object -Last 4 | ForEach-Object { Log "        $_" }; if ($LASTEXITCODE) { throw 'check failed' } } | Out-Null }
    if (-not $SkipBuild) { Step 'build' { npm run build 2>&1 | Tee-Object -FilePath (Join-Path $evidence 'build.log') | Select-Object -Last 2 | ForEach-Object { Log "        $_" }; if ($LASTEXITCODE) { throw 'build failed' } } | Out-Null }
    $buildInfo = Get-Content -Raw -LiteralPath (Join-Path $plugin 'build-info.json') | ConvertFrom-Json
    $batch.sourceHash = $buildInfo.sourceHash
    $batch.artifacts = $buildInfo.artifacts
    if ($Android) {
      Step 'android' {
        $androidOut = Join-Path $evidence 'android'
        & (Join-Path $plugin 'qa/Run-AndroidSuite.ps1') -Profile $Android -EvidenceRoot $androidOut 2>&1 | ForEach-Object { Log "        $_" }
        $suitePath = Join-Path $androidOut 'suite.json'
        if (-not (Test-Path -LiteralPath $suitePath)) { throw 'Android 套件没有写出 suite.json' }
        $suite = Get-Content -Raw -LiteralPath $suitePath | ConvertFrom-Json
        $batch.android = [ordered]@{ profile = $Android; status = $suite.status; releaseReady = $suite.releaseReady; assertions = $suite.journeys.assertions; output = $suite.output; journeys = @($suite.journeys.results | ForEach-Object { $_.id + $(if ($_.passed) { '' } else { '(FAIL)' }) }) }
        if ($suite.status -ne 'passed') { throw "Android 套件未通过：$($suite.status) $($suite.error)" }
      } | Out-Null
      $batch.status = 'passed'
      return
    }
    if ($NoTheme) { $ThemeSource = $null }
    if (-not $ThemeSource -and -not $NoTheme) {
      foreach ($candidate in Get-AttachedQaVaults -State $state) {
        if ($candidate.path -eq $vault) { continue }
        $probe = Join-Path $candidate.path ('.obsidian/themes/' + $ThemeName)
        if ((Test-Path -LiteralPath (Join-Path $probe 'manifest.json')) -and (Test-Path -LiteralPath (Join-Path $probe 'theme.css'))) { $ThemeSource = $probe; break }
      }
    }
    if ($ThemeSource) {
      if (-not (Test-Path -LiteralPath (Join-Path $ThemeSource 'theme.css'))) { throw "主题目录缺少 theme.css：$ThemeSource" }
      Step 'theme' {
        $appearancePath = Join-Path $vault '.obsidian/appearance.json'
        $appearanceBackup = if (Test-Path -LiteralPath $appearancePath) { Join-Path $evidence 'appearance.json.bak'; Copy-Item -LiteralPath $appearancePath -Destination $appearanceBackup -Force; $appearanceBackup } else { '' }
        $themeDir = Join-Path $vault ('.obsidian/themes/' + $ThemeName)
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $themeDir) | Out-Null
        Copy-Item -LiteralPath $ThemeSource -Destination $themeDir -Recurse -Force
        $themeInstalled = $true
        $appearance = if (Test-Path -LiteralPath $appearancePath) { Get-Content -Raw -LiteralPath $appearancePath | ConvertFrom-Json } else { [pscustomobject]@{} }
        $appearance | Add-Member -NotePropertyName cssTheme -NotePropertyValue $ThemeName -Force
        $appearance | ConvertTo-Json -Depth 5 -Compress | Set-Content -LiteralPath $appearancePath -Encoding utf8
        Invoke-QaEval -Code 'setTimeout(()=>require("@electron/remote").getCurrentWindow().webContents.reload(),50);({ok:true})' -Label 'theme-reload' -VaultName $vaultName -VaultPath $vault | Out-Null
        $ready = $false
        foreach ($i in 1..30) {
          Start-Sleep -Seconds 2
          try { $probe = Invoke-QaEval -Code '({ready:!!(window.app&&app.workspace&&app.workspace.layoutReady&&window.app.plugins)})' -Label 'theme-reload-ready' -VaultName $vaultName -VaultPath $vault -TimeoutSec 20; if ($probe.Value.ready) { $ready = $true; break } } catch {}
        }
        if (-not $ready) { throw '渲染进程重载后未就绪' }
        Start-Sleep -Seconds 3
        "theme=$ThemeName source=$ThemeSource"
      } | Out-Null
    } else { Log '[batch] theme: 未提供 -ThemeSource，且其他测试库里没有该主题；需要主题的采集会自行报告' }
    if ($EmulateMobile) {
      Step 'emulate-mobile' {
        Invoke-QaEval -Code 'require("@electron/remote").getCurrentWindow().setMinimumSize(320,600);require("@electron/remote").getCurrentWindow().setSize(390,844);setTimeout(()=>app.emulateMobile(true),50);({ok:true})' -Label 'emulate-mobile' -VaultName $vaultName -VaultPath $vault | Out-Null
        $ready = $false
        foreach ($i in 1..30) {
          Start-Sleep -Seconds 2
          try { $probe = Invoke-QaEval -Code '({ready:!!(window.app&&app.workspace&&app.workspace.layoutReady&&window.app.plugins),phone:document.body.classList.contains("is-phone")})' -Label 'emulate-mobile-ready' -VaultName $vaultName -VaultPath $vault -TimeoutSec 20; if ($probe.Value.ready) { $ready = $true; $batch.emulateMobile = $probe.Value; break } } catch {}
        }
        if (-not $ready) { throw '移动仿真重载后未就绪' }
        Start-Sleep -Seconds 3
      } | Out-Null
    }
    Step 'deploy' { & (Join-Path $plugin 'qa/Deploy-Plugin.ps1') -VaultName $vaultName -VaultPath $vault -BuildDirectory $plugin -Track $Track 2>&1 | ForEach-Object { Log "        $_" }; if ($LASTEXITCODE) { throw 'deploy failed' } } | Out-Null
    Step 'doctor' { & (Join-Path $plugin '.agents/skills/verify-daily-workbench/scripts/doctor.ps1') -VaultName $vaultName -VaultPath $vault -RequireBaseline -RequireTasks -Mobile:$EmulateMobile 2>&1 | ForEach-Object { Log "        $_" }; if ($LASTEXITCODE) { throw 'doctor failed' } } | Out-Null
    $wantsMousePark = $ParkMouse -eq 'on' -or ($ParkMouse -eq 'auto' -and ($Scripts.Count -gt 0 -or $Profile -eq 'visual'))
    if ($wantsMousePark) { Step 'park-mouse' { Invoke-QaEval -Code 'require("@electron/remote").getCurrentWindow().webContents.sendInputEvent({type:"mouseMove",x:2,y:2});({ok:true})' -Label 'park-mouse' -VaultName $vaultName -VaultPath $vault | Out-Null } | Out-Null }
    $out = Join-Path $evidence $(if ($Scripts.Count) { 'subset' } else { $Profile })
    Step 'suite' {
      $arguments = @{ VaultName = $vaultName; VaultPath = $vault; Track = $Track; OutputDirectory = $out }
      if ($Scripts.Count) { $arguments.Scripts = $Scripts } else { $arguments.Profile = $Profile }
      if ($AllowSkipped) { $arguments.AllowSkipped = $true }
      if ($ContinueOnError) { $arguments.ContinueOnError = $true }
      & (Join-Path $plugin 'qa/Run-QaSuite.ps1') @arguments 2>&1 | ForEach-Object { Log "        $_" }
      $suitePath = Join-Path $out 'suite.json'
      if (-not (Test-Path -LiteralPath $suitePath)) { throw '套件没有写出 suite.json' }
      $suite = Get-Content -Raw -LiteralPath $suitePath | ConvertFrom-Json
      $batch.suite = [ordered]@{ path = $suitePath; status = $suite.status; releaseReady = $suite.releaseReady; scripts = @($suite.results).Count; assertions = $suite.assertions; skipped = @($suite.skipped).Count; failed = @($suite.results | Where-Object { $_.status -ne 'passed' } | ForEach-Object { $_.script }) }
      if ($suite.status -ne 'passed' -or (-not $AllowSkipped -and -not $suite.releaseReady)) { throw "套件未通过：$($suite.status) releaseReady=$($suite.releaseReady)" }
    } | Out-Null
    $batch.status = 'passed'
  } finally { Pop-Location }
} catch {
  $batch.error = $_.Exception.Message
  Log "[batch] 失败：$($_.Exception.Message)"
} finally {
  if ($themeInstalled) {
    try {
      if ($themeDir -and (Test-Path -LiteralPath $themeDir)) { Remove-Item -LiteralPath $themeDir -Recurse -Force }
      $themesRoot = Join-Path $vault '.obsidian/themes'
      if ((Test-Path -LiteralPath $themesRoot) -and -not (Get-ChildItem -LiteralPath $themesRoot -Force)) { Remove-Item -LiteralPath $themesRoot -Force }
      if ($appearanceBackup) { Copy-Item -LiteralPath $appearanceBackup -Destination (Join-Path $vault '.obsidian/appearance.json') -Force }
      Log '[batch] 测试库主题目录与 appearance.json 已恢复'
    } catch { Log "[batch] 恢复主题失败：$($_.Exception.Message)"; $batch.status = 'failed'; $batch.restoreError = $_.Exception.Message }
  }
  $batch.finished = (Get-Date).ToString('o')
  $batch.seconds = [Math]::Round($sw.Elapsed.TotalSeconds, 1)
  if ($EmulateMobile) {
  try {
    Invoke-QaEval -Code 'setTimeout(()=>app.emulateMobile(false),50);({ok:true})' -Label 'emulate-mobile-off' -VaultName $vaultName -VaultPath $vault -TimeoutSec 30 | Out-Null
    Log '[batch] 已关闭移动仿真'
  } catch { Log "[batch] 关闭移动仿真失败：$($_.Exception.Message)"; $batch.restoreError = $_.Exception.Message; $batch.status = 'failed' }
}
  $batch | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $evidence 'batch.json') -Encoding utf8
  Log "[batch] $($batch.status) in $([Math]::Round($sw.Elapsed.TotalMinutes, 1)) min -> $evidence"
}
if ($batch.status -ne 'passed') { exit 1 }
exit 0
