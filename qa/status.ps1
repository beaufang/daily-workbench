param(
  [string]$QaVaultPath,
  [string]$MainVaultPath,
  [switch]$Json
)
$ErrorActionPreference = 'Continue'

$pluginRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$repoRoot = $pluginRoot
if (-not $QaVaultPath) {
  $qaTrackLib = Join-Path $PSScriptRoot 'track-lib.ps1'
  if (Test-Path -LiteralPath $qaTrackLib) {
    . $qaTrackLib
    $QaVaultPath = Resolve-QaVaultPath -State (Read-TrackState) -Name 'codex-home-qa'
  } else {
    $workspaceRoot = (Split-Path -Parent $repoRoot).Replace('\', '/').TrimEnd('/')
    $QaVaultPath = if ($env:WB_QA_VAULT_ROOT) { "$($env:WB_QA_VAULT_ROOT.Replace('\','/').TrimEnd('/'))/codex-home-qa" } else { "$workspaceRoot/codex-home-qa" }
  }
}
$mainVaultPlugin = if ($MainVaultPath) { Join-Path $MainVaultPath '.obsidian/plugins/daily-workbench' }
$qaVaultPlugin = Join-Path $QaVaultPath '.obsidian/plugins/daily-workbench'

$warns = New-Object System.Collections.Generic.List[string]
$issues = New-Object System.Collections.Generic.List[string]

function Get-JsonVersion {
  param([string]$Path)
  if (-not (Test-Path -LiteralPath $Path)) { return $null }
  try { return (Get-Content -Raw -LiteralPath $Path | ConvertFrom-Json).version } catch { return $null }
}
function Get-Sha {
  param([string]$Path)
  if (-not (Test-Path -LiteralPath $Path)) { return $null }
  return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

$pkgVersion = Get-JsonVersion (Join-Path $pluginRoot 'package.json')
$manifestVersion = Get-JsonVersion (Join-Path $pluginRoot 'manifest.json')
$readmePath = Join-Path $pluginRoot 'README.md'
$readmeVersion = $null
if (Test-Path -LiteralPath $readmePath) {
  $m = Select-String -LiteralPath $readmePath -Pattern '(\d+\.\d+\.\d+) 的验收要点' -List
  if ($m) { $readmeVersion = $m.Matches[0].Groups[1].Value }
}
if ($pkgVersion -ne $manifestVersion) {
  $issues.Add("package.json ($pkgVersion) 与 manifest.json ($manifestVersion) 版本不一致")
}
if ($readmeVersion -and $readmeVersion -ne $manifestVersion) {
  $warns.Add("README 验收要点写的是 $readmeVersion，manifest.json 是 $manifestVersion（README 通常领先，说明该版本还没部署）")
}

$artifactMtime = @{}
foreach ($name in @('main.js', 'styles.css', 'manifest.json')) {
  $p = Join-Path $pluginRoot $name
  if (Test-Path -LiteralPath $p) { $artifactMtime[$name] = (Get-Item -LiteralPath $p).LastWriteTime }
}
$newestSource = Get-ChildItem -LiteralPath (Join-Path $pluginRoot 'src') -Recurse -File -Filter *.ts -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
$stylePath = Join-Path $pluginRoot 'styles.css'
$newestInput = $newestSource
if (Test-Path -LiteralPath $stylePath) {
}
$builtAt = $artifactMtime['main.js']
$buildStale = $false
if ($builtAt -and $newestInput -and $newestInput.LastWriteTime -gt $builtAt) {
  $buildStale = $true
  $warns.Add("main.js 比 src/ 里最新的改动旧（$($newestInput.Name) 更新）：先 npm run build")
}

function Get-DeployState {
  param([string]$Dir)
  $state = [ordered]@{ path = $Dir; present = (Test-Path -LiteralPath $Dir); version = $null; mainJsMatches = $null; stylesMatches = $null; manifestMatches = $null }
  if (-not $state.present) { return $state }
  $state.version = Get-JsonVersion (Join-Path $Dir 'manifest.json')
  foreach ($pair in @(@('main.js', 'mainJsMatches'), @('styles.css', 'stylesMatches'), @('manifest.json', 'manifestMatches'))) {
    $repoSha = Get-Sha (Join-Path $pluginRoot $pair[0])
    $depSha = Get-Sha (Join-Path $Dir $pair[0])
    $state[$pair[1]] = if ($repoSha -and $depSha) { $repoSha -eq $depSha } else { $null }
  }
  return $state
}
$mainVault = if ($mainVaultPlugin) { Get-DeployState $mainVaultPlugin }
$qaVault = Get-DeployState $qaVaultPlugin

if ($mainVault.present) {
  if ($mainVault.version -ne $manifestVersion) {
    $warns.Add("主库已部署 $($mainVault.version)，仓库是 $manifestVersion —— 仓库领先，等用户说「更新」再部署")
  }
  if ($mainVault.mainJsMatches -eq $false -or $mainVault.stylesMatches -eq $false) {
    $warns.Add('主库三件套与仓库构建不一致（可能是有意保留旧版，也可能是漏了部署）')
  }
} elseif ($mainVaultPlugin) {
  $warns.Add("主库没装这个插件：$mainVaultPlugin")
}
if (-not $qaVault.present) {
  $warns.Add("合成测试库未部署插件：$qaVaultPlugin（先跑 Deploy-Plugin.ps1）")
} elseif ($qaVault.version -ne $manifestVersion -or $qaVault.mainJsMatches -eq $false -or $qaVault.stylesMatches -eq $false) {
  $warns.Add("合成测试库部署已过期（版本 $($qaVault.version)，main.js 一致=$($qaVault.mainJsMatches)，styles.css 一致=$($qaVault.stylesMatches)）：跑 Deploy-Plugin.ps1")
}

$git = [ordered]@{ branch = $null; head = $null; subject = $null; dirtyTracked = 0; dirtyUntracked = 0 }
Push-Location $repoRoot
$git.branch = (git rev-parse --abbrev-ref HEAD 2>$null)
$git.head = (git rev-parse --short HEAD 2>$null)
$git.subject = (git log -1 --pretty=%s 2>$null)
$porcelain = git status --porcelain 2>$null
if ($porcelain) {
  $git.dirtyTracked = ($porcelain | Where-Object { $_ -notmatch '^\?\?' }).Count
  $git.dirtyUntracked = ($porcelain | Where-Object { $_ -match '^\?\?' }).Count
}
Pop-Location

$result = [ordered]@{
  repoRoot = $repoRoot
  version = [ordered]@{ package = $pkgVersion; manifest = $manifestVersion; readmeFirstSection = $readmeVersion; buildStale = $buildStale }
  deployed = [ordered]@{ mainVault = $mainVault; qaVault = $qaVault }
  git = $git
  warnings = @($warns)
  failures = @($issues)
}

if ($Json) {
  $result | ConvertTo-Json -Depth 6
} else {
  Write-Output "== 工作台状态 =="
  Write-Output "版本        package=$pkgVersion manifest=$manifestVersion README=$readmeVersion"
  Write-Output "构建        $(if ($buildStale) { '过期，需要 npm run build' } else { '与 src/ 同步' })"
  Write-Output "主库部署    $(if ($mainVault.present) { "$($mainVault.version)（main.js 一致=$($mainVault.mainJsMatches), styles.css 一致=$($mainVault.stylesMatches)）" } else { if ($MainVaultPath) { '未安装' } else { '未指定 -MainVaultPath' } })"
  Write-Output "测试库部署  $(if ($qaVault.present) { "$($qaVault.version)（main.js 一致=$($qaVault.mainJsMatches), styles.css 一致=$($qaVault.stylesMatches)）" } else { if ($MainVaultPath) { '未安装' } else { '未指定 -MainVaultPath' } })"
  Write-Output "git         $($git.branch) @ $($git.head) — $($git.subject)"
  Write-Output "工作区      已跟踪改动 $($git.dirtyTracked) 项，未跟踪 $($git.dirtyUntracked) 项"
  foreach ($line in $warns) { Write-Output "[WARN] $line" }
  foreach ($line in $issues) { Write-Output "[FAIL] $line" }
  Write-Output ""
  Write-Output ($result | ConvertTo-Json -Depth 6 -Compress)
}

if ($issues.Count -gt 0) { exit 1 }
exit 0
