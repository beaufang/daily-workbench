#requires -Version 7.3
param(
  [Parameter(Mandatory)][string]$Track,
  [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9][A-Za-z0-9._-]*$')][string]$Label,
  [string[]]$Scripts = @(),
  [ValidateSet('full','visual','tasks','records','layout','settings')][string]$Profile = 'full',
  [switch]$EmulateMobile,
  [string]$EvidenceRoot,
  [switch]$SkipCheck,
  [switch]$SkipBuild,
  [switch]$ContinueOnError
)
$ErrorActionPreference = 'Stop'
$qa = Split-Path -Parent $PSScriptRoot
. "$qa/track-lib.ps1"
. "$qa/session-lib.ps1"
$source = Resolve-QaFullPath (Split-Path -Parent $qa)
$state = Read-TrackState
$runner = $state.tracks | Where-Object { $_.status -eq 'active' -and $_.path -eq $source }
$product = Get-TrackEntry -State $state -Slug $Track
if (!$runner.qaVault -or !$product -or $product.status -ne 'active') { throw '需要已登记的构建轨道和带合成库的验收轨道' }
$plugin = Resolve-QaFullPath $product.path
$vaultName = $runner.qaVault
$vault = Assert-QaVaultPath (Get-QaVaultEntry -State $state -Name $vaultName).path
$session = @{VaultName=$vaultName; VaultPath=$vault}
if (!$EvidenceRoot) { $EvidenceRoot = Get-EvidenceRootDefault }
$evidence = Join-Path (Assert-QaVaultPath $EvidenceRoot) "migration/$Track/$Label"
if (Test-Path -LiteralPath $evidence) { throw "证据目录已存在，请更换标签：$evidence" }
if ($EmulateMobile -and !$Scripts.Count) { throw '移动仿真需明确指定移动采集脚本' }
if ($Scripts -contains 'capture-task-batch-add-mobile.js' -and !$EmulateMobile) { throw '移动采集需要 -EmulateMobile' }

function Get-CleanCommit($dir) {
  $head = git -C $dir rev-parse HEAD
  if ($LASTEXITCODE -or !$head) { throw "无法读取提交 $dir" }
  $changes = git -C $dir status --porcelain
  if ($LASTEXITCODE -or $changes) { throw "验收前须固定干净提交 $dir" }
  return $head
}
$batch = [ordered]@{
  status='failed'; track=$Track; commit=Get-CleanCommit $plugin; runner=$runner.slug; runnerCommit=Get-CleanCommit $source
  vault=$vaultName; started=(Get-Date).ToString('o'); mobile=[bool]$EmulateMobile; checkSkipped=[bool]$SkipCheck
}
New-Item -ItemType Directory -Path $evidence | Out-Null
Write-Host "[migration] $evidence"
function Eval-Window([string]$Code) {
  (Invoke-QaEval @session -Code $Code -Label 'migration-window' -TimeoutSec 20).Value
}
function Get-WindowState {
  Eval-Window '(()=>{const w=require("@electron/remote").getCurrentWindow();return {ready:!!app.workspace.layoutReady,mobile:!!app.isMobile,phone:document.body.classList.contains("is-phone"),bounds:w.getBounds(),min:w.getMinimumSize(),max:w.isMaximized(),theme:app.customCss.theme||"",width:innerWidth,height:innerHeight}})()'
}
function Set-MobileMode([bool]$Enabled) {
  $flag = if ($Enabled) { 'true' } else { 'false' }
  $null = Eval-Window "setTimeout(()=>app.emulateMobile($flag),100);({ok:true})"
  foreach ($i in 1..30) {
    Start-Sleep -Milliseconds 600
    try { $ready = Get-WindowState } catch { continue }
    if ($ready.ready -and $ready.mobile -eq $Enabled -and (!$Enabled -or $ready.phone)) { return }
  }
  throw "移动仿真切换未就绪 $Enabled"
}
$lease = $null
$initial = $null
try {
  Push-Location $plugin
  try {
    if (!$SkipCheck) { npm run check *> "$evidence/check.log"; if ($LASTEXITCODE) { throw 'check failed' } }
    if (!$SkipBuild) { npm run build *> "$evidence/build.log"; if ($LASTEXITCODE) { throw 'build failed' } }
    $batch.sourceHash = Assert-QaBuiltSource $plugin
    $batch.artifacts = (Get-Content build-info.json -Raw | ConvertFrom-Json).artifacts
  } finally { Pop-Location }
  $lease = Enter-QaLease -VaultPath $vault -OwnerLabel 'migration' -Track $Track
  $initial = Get-WindowState
  $batch.initial = $initial
  $width = if ($EmulateMobile) { 390 } else { 1400 }
  $height = if ($EmulateMobile) { 844 } else { 900 }
  if ($EmulateMobile -and !$initial.phone) {
    $null = Eval-Window "(()=>{const w=require('@electron/remote').getCurrentWindow();if(w.isMaximized())w.unmaximize();w.setMinimumSize(320,600);w.setContentSize($width,$height);return {ok:true}})()"
    Start-Sleep -Milliseconds 300
  }
  if ($initial.mobile -ne [bool]$EmulateMobile -or ($EmulateMobile -and !$initial.phone)) { Set-MobileMode $EmulateMobile }
  $null = Eval-Window "(()=>{const w=require('@electron/remote').getCurrentWindow();if(w.isMaximized())w.unmaximize();w.setMinimumSize(320,600);w.setContentSize($width,$height);w.webContents.sendInputEvent({type:'mouseMove',x:2,y:2});return {ok:true}})()"
  Start-Sleep -Milliseconds 500
  $batch.window = Get-WindowState
  if (!$EmulateMobile -and ($Profile -eq 'visual' -or ($Scripts -match '^capture-')) -and $initial.theme -ne 'Minimal') {
    $themePath = Join-Path $vault '.obsidian/themes/Minimal/theme.css'
    if (!(Test-Path -LiteralPath $themePath -PathType Leaf)) { throw '请先在合成库安装 Minimal 主题' }
    $null = Eval-Window '(async()=>{await app.customCss.setTheme("Minimal");return {ok:true}})()'
    Start-Sleep -Milliseconds 600
  }
  & "$qa/Deploy-Plugin.ps1" @session -BuildDirectory $plugin -Track $Track -NoLease *> "$evidence/deploy.log"
  & "$source/.agents/skills/verify-daily-workbench/scripts/doctor.ps1" @session -BuildDirectory $plugin -ParentLease $lease -RequireBaseline -RequireTasks -Mobile:$EmulateMobile *> "$evidence/doctor.log"
  if ($LASTEXITCODE) { throw 'doctor failed' }
  $out = Join-Path $evidence $(if ($Scripts.Count) { 'subset' } else { $Profile })
  & "$qa/Run-QaSuite.ps1" @session -Track $Track -BuildDirectory $plugin -ParentLease $lease -OutputDirectory $out -Scripts $Scripts -Profile $Profile -ContinueOnError:$ContinueOnError *> "$evidence/run.log"
  $result = Get-Content "$out/suite.json" -Raw | ConvertFrom-Json
  if (!$result.releaseReady -or $result.status -ne 'passed') { throw 'suite failed' }
  $batch.status = 'passed'
} catch {
  $batch.error = $_.Exception.Message
} finally {
  try {
    if ($initial) {
      $cur = Get-WindowState
      if ($cur.mobile -ne $initial.mobile -or $cur.phone -ne $initial.phone) { Set-MobileMode $initial.mobile }
      $saved = $initial | ConvertTo-Json -Compress
      $null = Eval-Window "(async()=>{const s=$saved,w=require('@electron/remote').getCurrentWindow();if((app.customCss.theme||'')!==s.theme)await app.customCss.setTheme(s.theme);w.setMinimumSize(...s.min);w.setBounds(s.bounds);if(s.max)w.maximize();return {ok:true}})()"
      $batch.restored = Get-WindowState
      if ($batch.restored.mobile -ne $initial.mobile -or $batch.restored.phone -ne $initial.phone -or $batch.restored.theme -ne $initial.theme) { throw '测试库状态未还原' }
    }
    if ((Get-CleanCommit $plugin) -ne $batch.commit -or (Get-CleanCommit $source) -ne $batch.runnerCommit) { throw '产品或验收脚本已变化' }
  } catch {
    $batch.status = 'failed'
    $batch.cleanupError = $_.Exception.Message
  } finally {
    Exit-QaLease $lease
    $batch.finished = (Get-Date).ToString('o')
    $batch | ConvertTo-Json -Depth 8 | Set-Content "$evidence/batch.json"
  }
}
if ($batch.status -ne 'passed') { throw "$($batch.error) $($batch.cleanupError) See $evidence" }
Write-Host "[migration] passed: $($result.results.Count) scripts, $($result.assertions) assertions"
