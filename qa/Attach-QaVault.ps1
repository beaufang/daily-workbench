param(
  [string]$Name = 'codex-home-qa',
  [string]$Path,
  [string]$ExistingDir,
  [string]$Root,
  [string]$ObsidianCli,
  [string]$Track = 'attach',
  [switch]$Discover,
  [switch]$NoRegister,
  [switch]$SkipDeploy,
  [switch]$SkipTasksPlugin,
  [string]$TasksPluginPath,
  [switch]$Force
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'track-lib.ps1')
. (Join-Path $PSScriptRoot 'session-lib.ps1')

function Write-Step { param([string]$Text) Write-Host "[vault] $Text" }
function Write-Warn2 { param([string]$Text) Write-Warning $Text }

$cli = Get-ObsidianCli -ObsidianCli $ObsidianCli
$mainCheckout = Get-MainCheckout -RepoHint $PSScriptRoot
$pluginDir = $mainCheckout
$state = Read-TrackState -Root $Root

if ($Discover) {
  $roots = @((Get-QaVaultRootDefault), (Get-HostWorkspaceRoot), 'D:/notes', $env:USERPROFILE) |
    Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique
  $found = New-Object System.Collections.Generic.List[object]
  foreach ($r in $roots) {
    foreach ($dir in Get-ChildItem -LiteralPath $r -Directory -ErrorAction SilentlyContinue) {
      $candidate = $dir.FullName.Replace('\', '/')
      if ($candidate -eq $mainCheckout -or $candidate.StartsWith($mainCheckout + '/')) { continue }
      $looksLikeVault = (Test-Path -LiteralPath (Join-Path $dir.FullName '.obsidian')) -and (Test-Path -LiteralPath (Join-Path $dir.FullName 'Home.md'))
      $isQa = Test-Path -LiteralPath (Join-Path $dir.FullName 'Private\marker.md')
      if ($looksLikeVault -or $isQa) {
        $found.Add([pscustomobject]@{ path = $candidate; qaMarker = $isQa; inPool = (@($state.qaVaults | Where-Object { $_.path -eq $candidate })).Count -gt 0 })
      }
    }
  }
  if ($found.Count -eq 0) { Write-Step '本机没找到现成的库；直接跑不带 -Discover 的附加命令即可从零建一个。'; return }
  Write-Host ''
  Write-Host "本机看起来像测试库的目录（qaMarker=有合成夹具占位，进池=已登记）：" -ForegroundColor Cyan
  foreach ($f in $found) { Write-Host ("  {0}  qaMarker={1}  inPool={2}" -f $f.path, $f.qaMarker, $f.inPool) }
  Write-Host ''
  Write-Host "附加其中一个：& '$PSScriptRoot/Attach-QaVault.ps1' -Name <库名> -ExistingDir '<路径>'"
  return
}

if ($ExistingDir) {
  if (-not (Test-Path -LiteralPath $ExistingDir)) { throw "-ExistingDir 不存在：$ExistingDir" }
  $targetPath = ([System.IO.Path]::GetFullPath($ExistingDir)).Replace('\', '/').TrimEnd('/')
  if (-not (Test-Path -LiteralPath (Join-Path $targetPath '.obsidian'))) {
    throw "$ExistingDir 不像一个 Obsidian 库（没有 .obsidian）。确认路径，或去掉 -ExistingDir 让脚本从零建。"
  }
} else {
  $targetPath = Resolve-QaVaultPath -State $state -Name $Name -Path $Path
}
$targetPath = Assert-QaVaultPath -VaultPath $targetPath
if (-not (Test-Slug -Slug $Name)) { throw "库名只能是小写字母/数字/.-_：$Name" }

Write-Host ''
Write-Host "附加测试库 $Name -> $targetPath" -ForegroundColor Cyan
if (Test-Path -LiteralPath $targetPath) { Write-Host ("  已存在   True（会核对并补齐，不覆盖笔记正文）") } else { Write-Host '  已存在   False（从零重建）' }

$bootstrap = $false
if (-not (Test-Path -LiteralPath $targetPath)) {
  New-Item -ItemType Directory -Force -Path $targetPath | Out-Null
  $bootstrap = $true
} elseif (-not (Test-Path -LiteralPath (Join-Path $targetPath '.obsidian'))) {
  $leftovers = @(Get-ChildItem -LiteralPath $targetPath -Force -ErrorAction SilentlyContinue)
  if ($leftovers.Count -gt 0 -and -not $Force) {
    throw "目录非空但不是 Obsidian 库：$targetPath（$($leftovers.Count) 项）。确认路径，或 -Force 明确用它。"
  }
  $bootstrap = $true
}
if ($bootstrap) {
  Write-Step '造合成夹具与最小 .obsidian 配置（Create-Fixtures.ps1）…'
  New-Item -ItemType Directory -Force -Path (Join-Path $targetPath '.obsidian') | Out-Null
  & (Join-Path $PSScriptRoot 'Create-Fixtures.ps1') -VaultPath $targetPath -VaultName $Name
  Write-Step '夹具完成。'
} else {
  if (-not (Test-Path -LiteralPath (Join-Path $targetPath 'Home.md'))) {
    Write-Warn2 "目录里没有 Home.md：可能不是合成测试库。确认无误再继续（本脚本不会删任何东西）。"
  }
  Write-Step '库目录已存在，跳过夹具（幂等：不会覆盖已有笔记）。'
}

if (-not $SkipTasksPlugin) {
  $tasksTarget = Join-Path $targetPath '.obsidian/plugins/obsidian-tasks-plugin'
  if (Test-Path -LiteralPath (Join-Path $tasksTarget 'main.js')) {
    Write-Step 'Tasks 插件已就位。'
  } elseif ($TasksPluginPath) {
    $files = @('main.js', 'manifest.json')
    foreach ($file in $files) {
      if (-not (Test-Path -LiteralPath (Join-Path $TasksPluginPath $file) -PathType Leaf)) {
        throw "Tasks 构建缺少 $file"
      }
    }
    New-Item -ItemType Directory -Force -Path $tasksTarget | Out-Null
    foreach ($file in ($files + 'styles.css')) {
      $source = Join-Path $TasksPluginPath $file
      if (Test-Path -LiteralPath $source -PathType Leaf) {
        Copy-Item -LiteralPath $source -Destination (Join-Path $tasksTarget $file)
      }
    }
    Write-Step 'Tasks 插件产物已复制到合成测试库。'
  } else {
    Write-Warn2 '需要 Tasks 的旅程要求测试库安装 obsidian-tasks-plugin，可用 -TasksPluginPath 指定 Tasks 产物目录。'
  }
}

$registered = Get-RegisteredVaults -ObsidianCli $cli
$alreadyOpen = ($registered -contains $Name)
if ($NoRegister) {
  Write-Step '按要求跳过注册（-NoRegister）：现在还没法用 CLI 驱动它。'
} elseif ($alreadyOpen) {
  Write-Step "已在 Obsidian 里注册：$Name"
} else {
  $hostVault = @($registered | Where-Object { $_ -ne $Name })[0]
  if (-not $hostVault) {
    throw "Obsidian 里一个库都没注册，没法用它打开新库。先用 Obsidian 打开一次主库（或任意库），再重跑本脚本；也可以手工 File → Open vault 打开 $targetPath。"
  }
  Write-Step "让 Obsidian 打开新库（经已注册的 $hostVault 窗口）…"
  $code = "code=require('electron').ipcRenderer.sendSync('vault-open','$targetPath',false)"
  $null = & $cli "vault=$hostVault" 'eval' $code 2>&1 | Out-String
  $deadline = (Get-Date).AddSeconds(20)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 1
    if ((Get-RegisteredVaults -ObsidianCli $cli) -contains $Name) { break }
  }
  $alreadyOpen = ((Get-RegisteredVaults -ObsidianCli $cli) -contains $Name)
  if ($alreadyOpen) { Write-Step "已注册：$Name" }
  else { Write-Warn2 "没等到 $Name 出现在 vaults 列表里。手工用 Obsidian 打开一次 $targetPath 即可注册；注册前后面的部署与体检会跳过。" }
}

if ($alreadyOpen) {
  $restrict = (& $cli "vault=$Name" 'plugins:restrict' 2>&1 | Out-String).Trim()
  if ($restrict -eq 'off') {
    Write-Step '受限模式已关（插件会正常装载）。'
  } else {
    Write-Step "受限模式是 '$restrict'，关掉它…"
    $null = & $cli "vault=$Name" 'plugins:restrict' 'off' 2>&1 | Out-String
    Start-Sleep -Seconds 3
    $after = (& $cli "vault=$Name" 'plugins:restrict' 2>&1 | Out-String).Trim()
    if ($after -eq 'off') { Write-Step '受限模式已关。' }
    else { Write-Warn2 "受限模式仍是 '$after'：在 Obsidian 里给这个库打开社区插件开关，否则旅程驱动不起来。" }
  }
}

$deployed = $false
if ($alreadyOpen -and -not $SkipDeploy) {
  if (-not (Test-Path -LiteralPath (Join-Path $pluginDir 'main.js'))) {
    Write-Step '仓库里没有 main.js，先 npm run build …'
    Push-Location $pluginDir
    try { $null = & npm run build 2>&1 } finally { Pop-Location }
  }
  Write-Step '部署构建产物…'
  $deployOutput = & (Join-Path $PSScriptRoot 'Deploy-Plugin.ps1') -VaultName $Name -VaultPath $targetPath -BuildDirectory $pluginDir -Track $Track 2>&1 | Out-String
  Write-Host $deployOutput.Trim()
  $deployed = ($deployOutput -match '"enabled":\s*true')
  if (-not $deployed) {
    Write-Step '插件还没装载，等 6 秒重试一次（新库窗口首帧未就绪是常见情形）…'
    Start-Sleep -Seconds 6
    $deployOutput = & (Join-Path $PSScriptRoot 'Deploy-Plugin.ps1') -VaultName $Name -VaultPath $targetPath -BuildDirectory $pluginDir -Track $Track 2>&1 | Out-String
    Write-Host $deployOutput.Trim()
    $deployed = ($deployOutput -match '"enabled":\s*true')
  }
  if (-not $deployed) { Write-Warn2 '重试后插件仍未装载：看上面的 [error] 行，或在 Obsidian 里手工启用一次再重跑本脚本。' }
}

$entry = [pscustomobject]@{
  name = $Name; path = $targetPath; attachedAt = (Get-Date).ToString('o')
  host = $env:COMPUTERNAME; bootstrapped = $bootstrap
}
$state.qaVaults = @(@(@($state.qaVaults) | Where-Object { $_.name -ne $Name }) + @($entry) | Sort-Object -Property name)
Write-TrackState -Root $Root -State $state
Write-Step "已登记进本机测试库池：$(Get-TrackStatePath -Root $Root)"

$doctorPath = Join-Path $mainCheckout '.agents/skills/verify-obsidian-home/scripts/doctor.ps1'
if ($alreadyOpen -and -not $SkipDeploy -and (Test-Path -LiteralPath $doctorPath)) {
  Write-Host ''
  Write-Step '体检（doctor.ps1）…'
  $doctorOutput = & $doctorPath -VaultName $Name -VaultPath $targetPath 2>&1 | Out-String
  $doctorCode = $LASTEXITCODE
  ($doctorOutput.Trim() -split "`n" | Select-Object -Last 6) | ForEach-Object { Write-Host "  $_" }
  if ($doctorCode -eq 0) { Write-Host "  [OK] 可驱动" -ForegroundColor Green } else { Write-Warn2 "doctor 退出码 $doctorCode：按上面输出处理后重跑本脚本。" }
}

Write-Host ''
Write-Host "[OK] $Name 已附加到本机（$targetPath）" -ForegroundColor Green
Write-Host '接下来：'
Write-Host "  & '$PSScriptRoot/New-Track.ps1' -Slug <轨道> -Note '<做什么>' -QaVault $Name"
Write-Host "  & '$PSScriptRoot/Deploy-Plugin.ps1' -VaultName $Name -VaultPath '$targetPath' -BuildDirectory '<轨道构建目录>' -Track <轨道>"
Write-Host "  & '$PSScriptRoot/Show-Tracks.ps1'"
Write-Host ''
Write-Host "注：注册表是**本机**状态、不随仓库同步；换机器时在新机器上重跑本脚本即可（路径可以完全不同）。"
