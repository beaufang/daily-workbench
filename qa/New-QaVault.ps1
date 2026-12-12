param(
  [Parameter(Mandatory=$true)][string]$Name,
  [string]$Path,
  [string]$Root,
  [string]$SourceVaultPath,
  [string]$ObsidianCli,
  [switch]$Minimal,
  [switch]$SkipFixtures,
  [switch]$Register,
  [switch]$Force
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'track-lib.ps1')
. (Join-Path $PSScriptRoot 'session-lib.ps1')

function Write-Step { param([string]$Text) Write-Host "[vault] $Text" }
function Write-Warn2 { param([string]$Text) Write-Warning $Text }

if (-not (Test-Slug -Slug $Name)) { throw "库名只能是小写字母/数字/.-_：$Name" }
$state = Read-TrackState -Root $Root
$ObsidianCli = Get-ObsidianCli -ObsidianCli $ObsidianCli
$targetPath = if ($Path) { $Path } else { ((Get-QaVaultRootDefault) + '/' + $Name) }
$targetPath = [System.IO.Path]::GetFullPath($targetPath).Replace('\', '/').TrimEnd('/')
$targetPath = Assert-QaVaultPath -VaultPath $targetPath
if (-not $SourceVaultPath) { $SourceVaultPath = Resolve-QaVaultPath -State $state -Name 'codex-home-qa' }

if (@($state.qaVaults | Where-Object { $_.name -eq $Name }).Count -gt 0 -and -not $Force) {
  throw "轨道表里已经有 QA 库 $Name。要重建先手动从 $((Get-TrackStatePath -Root $Root)) 的 qaVaults 里删掉它。"
}
if ((Test-Path -LiteralPath $targetPath) -and -not $Force) {
  $existing = @(Get-ChildItem -LiteralPath $targetPath -Force -ErrorAction SilentlyContinue)
  if ($existing.Count -gt 0) { throw "目标目录非空：$targetPath（要覆盖加 -Force，或换个 -Path）" }
}
$sourcePath = Assert-QaVaultPath -VaultPath $SourceVaultPath
$sourceName = Split-Path -Leaf $sourcePath
if ($targetPath -eq $sourcePath) { throw '目标库与源库是同一个路径。' }
if (-not (Test-Path -LiteralPath (Join-Path $sourcePath '.obsidian'))) {
  throw "源库没有 .obsidian 配置：$sourcePath（用 -SourceVaultPath 指定一个现成的合成库）"
}

$registered = Get-RegisteredVaults -ObsidianCli $ObsidianCli
if ($registered -contains $Name) { Write-Warn2 "Obsidian 里已经有名为 $Name 的库；CLI 按名字解析会歧义，建议换个名字。" }

Write-Step "建库：$targetPath（配置骨架复制自 $sourceName）"
New-Item -ItemType Directory -Force -Path $targetPath | Out-Null
$exclude = @('workspace.json', 'workspace-mobile.json', '.qa-lease.json', '.qa-build.json', 'cache')
$minimalKeep = @('app.json', 'appearance.json', 'community-plugins.json', 'core-plugins.json', 'hotkeys.json', 'themes', 'snippets', 'plugins')
$copied = 0
$bytes = 0
foreach ($item in Get-ChildItem -LiteralPath (Join-Path $sourcePath '.obsidian') -Force) {
  if ($exclude -contains $item.Name) { continue }
  if ($Minimal -and ($minimalKeep -notcontains $item.Name)) { continue }
  if ($item.Name -eq 'plugins') {
    $pluginRoot = Join-Path $targetPath '.obsidian/plugins'
    New-Item -ItemType Directory -Force -Path $pluginRoot | Out-Null
    foreach ($plugin in Get-ChildItem -LiteralPath $item.FullName -Directory) {
      if ($plugin.Name -eq 'obsidian-git') {
        Write-Warn2 '跳过 obsidian-git：合成测试库不该做后台提交 / 推送。'
        continue
      }
      Copy-Item -LiteralPath $plugin.FullName -Destination (Join-Path $pluginRoot $plugin.Name) -Recurse -Force
      $copied++
      Write-Step "  插件：$($plugin.Name)"
    }
    continue
  }
  Copy-Item -LiteralPath $item.FullName -Destination (Join-Path $targetPath '.obsidian' $item.Name) -Recurse -Force
  $copied++
}
$enabledPath = Join-Path $targetPath '.obsidian/community-plugins.json'
if (Test-Path -LiteralPath $enabledPath) {
  try {
    $enabled = @(Get-Content -Raw -LiteralPath $enabledPath | ConvertFrom-Json)
    $pruned = @($enabled | Where-Object { $_ -ne 'obsidian-git' })
    if ($pruned.Count -ne $enabled.Count) {
      $pruned | ConvertTo-Json | Set-Content -LiteralPath $enabledPath -Encoding utf8
      Write-Step '已从 community-plugins.json 移除 obsidian-git'
    }
  } catch { Write-Warn2 "community-plugins.json 处理失败（不阻断）：$($_.Exception.Message)" }
}
$bytes = (Get-ChildItem -LiteralPath (Join-Path $targetPath '.obsidian') -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
Write-Step ("配置落盘 {0} 项，{1:N1} MB" -f $copied, ($bytes / 1MB))

if (-not $SkipFixtures) {
  Write-Step '造合成夹具（Create-Fixtures.ps1）…'
  & (Join-Path $PSScriptRoot 'Create-Fixtures.ps1') -VaultPath $targetPath -VaultName $Name
  Write-Step '夹具完成。'
}

$poolEntry = [pscustomobject]@{ name = $Name; path = $targetPath }
$state.qaVaults = @(@($state.qaVaults) + @($poolEntry) | Sort-Object -Property name -Unique)
Write-TrackState -Root $Root -State $state
Write-Step "已加入 QA 库池：$((Get-TrackStatePath -Root $Root))"

$registeredNow = $false
$restrictOff = $false
if ($Register) {
  Write-Step "用 Obsidian 打开新库（经 $sourceName 窗口发 vault-open）…"
  $code = "code=require('electron').ipcRenderer.sendSync('vault-open','$targetPath',false)"
  $out = & $ObsidianCli "vault=$sourceName" 'eval' $code 2>&1 | Out-String
  Start-Sleep -Seconds 4
  $after = Get-RegisteredVaults -ObsidianCli $ObsidianCli
  $registeredNow = ($after -contains $Name)
  if ($registeredNow) { Write-Step "已注册：$Name（CLI 现在能用 vault=$Name 驱动它）" }
  else {
    Write-Warn2 "没等到 $Name 出现在 vaults 列表里（CLI 回显：$($out.Trim())）。手工用 Obsidian 打开一次 $targetPath 即可注册。"
  }
  if ($registeredNow) {
    Write-Step '关闭该库的受限模式（plugins:restrict off）…'
    $null = & $ObsidianCli "vault=$Name" 'plugins:restrict' 'off' 2>&1 | Out-String
    Start-Sleep -Seconds 3
    $restrictState = (& $ObsidianCli "vault=$Name" 'plugins:restrict' 2>&1 | Out-String).Trim()
    $restrictOff = ($restrictState -eq 'off')
    if ($restrictOff) { Write-Step '受限模式已关闭，已启用的社区插件会随之装载。' }
    else { Write-Warn2 "受限模式仍是 '$restrictState'：手工在 Obsidian 里给这个库打开社区插件开关，否则旅程驱动不起来。" }
  }
} else {
  Write-Step "未注册（没加 -Register）。要驱动它，先用 Obsidian 打开一次 $targetPath。"
}

Write-Host ''
Write-Host "[OK] QA 库 $Name 就绪" -ForegroundColor Green
Write-Host "  路径       $targetPath"
Write-Host "  已注册     $registeredNow"
Write-Host "  受限模式   $(if (-not $Register) { '未处理（没注册）' } elseif ($restrictOff) { '已关闭' } else { '仍是开启——插件不会装载' })"
Write-Host ''
Write-Host '接下来（先部署一个构建，doctor 才会绿）：'
Write-Host "  & '$PSScriptRoot/New-Track.ps1' -Slug <轨道> -Note '<做什么>'   # 开轨道时 -QaVault auto 会挑到它"
Write-Host "  & '$PSScriptRoot/Deploy-Plugin.ps1' -VaultName $Name -VaultPath '$targetPath' -BuildDirectory '<插件目录>' -Track <轨道>"
Write-Host "  & '$PSScriptRoot/../.agents/skills/verify-daily-workbench/scripts/doctor.ps1' -VaultName $Name -VaultPath '$targetPath'"
