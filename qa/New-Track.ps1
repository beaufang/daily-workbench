param(
  [Parameter(Mandatory=$true)][string]$Slug,
  [string]$Base,
  [string]$Branch,
  [string]$Root,
  [ValidateSet('install','link')][string]$Deps = 'install',
  [string]$QaVault = 'auto',
  [string[]]$Owns = @(),
  [string]$Note = '',
  [switch]$Adopt,
  [string]$Path,
  [switch]$DryRun,
  [switch]$Force
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'track-lib.ps1')

function Write-Step { param([string]$Text) Write-Host "[track] $Text" }
function Write-Warn2 { param([string]$Text) Write-Warning $Text }

if (-not (Test-Slug -Slug $Slug)) {
  throw "slug 只能是小写字母/数字/.-_（例：layout-manager）：$Slug"
}
$trackRoot = Get-TrackRoot -Root $Root
$statePath = Get-TrackStatePath -Root $Root
$state = Read-TrackState -Root $Root
$mainCheckout = Get-MainCheckout -RepoHint $PSScriptRoot

if (Get-TrackEntry -State $state -Slug $Slug) {
  throw "轨道 $Slug 已在注册表里（$statePath）。先 Remove-Track.ps1 -Slug $Slug，或换个 slug。"
}

if ($Adopt) {
  if (-not $Path) { throw '-Adopt 需要同时给 -Path（既有工作树路径）。' }
  $adoptPath = [System.IO.Path]::GetFullPath($Path).Replace('\', '/').TrimEnd('/')
  $worktrees = Get-WorktreeList -RepoPath $mainCheckout
  $match = $worktrees | Where-Object { $_.path -eq $adoptPath }
  if (-not $match) { throw "-Path 不是本仓库的工作树：$adoptPath（先用 git worktree list 核对）" }
  $adoptBranch = $match.branch
  if (-not $Base) { $Base = 'main' }
  $entry = [ordered]@{
    slug = $Slug; branch = $adoptBranch; base = $Base; path = $adoptPath
    deps = $Deps; qaVault = if ($QaVault -eq 'none') { $null } else { $QaVault }
    owns = @($Owns); note = $Note; createdAt = (Get-Date).ToString('o'); status = 'active'; adopted = $true
  }
  if ($DryRun) { Write-Step "DRY-RUN 会登记：$($entry | ConvertTo-Json -Compress)"; return }
  $state.tracks = @($state.tracks) + @([pscustomobject]$entry)
  Write-TrackState -Root $Root -State $state
  Write-Step "已采纳并登记：$Slug -> $adoptBranch @ $adoptPath"
  Write-Step "看全局：& '$PSScriptRoot/Show-Tracks.ps1'"
  return
}

if (-not $Branch) { $Branch = "track/$Slug" }
$branchExists = Invoke-Git -RepoPath $mainCheckout -GitArgs @('rev-parse', '--verify', '--quiet', "refs/heads/$Branch") -AllowFailure
if ($branchExists.ExitCode -eq 0) { throw "分支已存在：$Branch（换个 -Branch，或先删掉它）" }
if (-not $Base) {
  $head = Invoke-Git -RepoPath $mainCheckout -GitArgs @('symbolic-ref', '--short', 'HEAD') -AllowFailure
  $Base = if ($head.ExitCode -eq 0) { $head.Text.Trim() } else { 'main' }
}
$baseExists = Invoke-Git -RepoPath $mainCheckout -GitArgs @('rev-parse', '--verify', '--quiet', "$Base^{commit}") -AllowFailure
if ($baseExists.ExitCode -ne 0) { throw "基点不存在：$Base" }
$worktreePath = Join-Path $trackRoot $Slug
$worktreePath = $worktreePath.Replace('\', '/')
if (Test-Path -LiteralPath $worktreePath) { throw "工作树路径已被占用：$worktreePath" }
$null = Assert-OutsideRepo -CandidatePath $worktreePath -RepoRoot $mainCheckout -Label '工作树路径'

$myVaults = @(Get-AttachedQaVaults -State $state)
$missingVaults = @(@($state.qaVaults) | Where-Object { $_.path -and -not (Test-Path -LiteralPath $_.path) })
if ($myVaults.Count -eq 0 -and $QaVault -ne 'none') {
  $hint = if ($missingVaults.Count -gt 0) { "池里的库目录不在这台机器上：$((@($missingVaults) | ForEach-Object { "$($_.name) -> $($_.path)" }) -join '；')。" } else { '本机还没附加过测试库。' }
  throw "$hint 先附加一个：& '$PSScriptRoot/Attach-QaVault.ps1' -Name codex-home-qa（可用 -Path 指定任意路径）。"
}
$claimedVaults = @{}
foreach ($track in @($state.tracks)) {
  if ($track.status -ne 'active') { continue }
  if ($track.qaVault) { $claimedVaults[$track.qaVault] = $track.slug }
}
$assignedVault = $null
if ($QaVault -eq 'none') {
  Write-Step 'QA 库：不分配（本轮不打算驱动测试库）'
} elseif ($QaVault -eq 'auto') {
  $registered = Get-RegisteredVaults
  foreach ($vault in $myVaults) {
    if ($registered.Count -gt 0 -and ($registered -notcontains $vault.name)) { continue }
    if ($claimedVaults.ContainsKey($vault.name)) { continue }
    $lease = Get-QaLease -VaultPath $vault.path
    if ($lease -and $lease.Fresh) { continue }
    $assignedVault = $vault
    break
  }
  if (-not $assignedVault) {
    if ($Force) {
      $assignedVault = @($myVaults)[0]
      Write-Warn2 "QA 库池都占着或未注册；-Force 兜底复用 $($assignedVault.name)（并发验证会互相踩，见 AGENTS.md）。"
    } else {
      throw "没有空闲的 QA 库。本机已附加：$((@($myVaults) | ForEach-Object { $_.name }) -join ', ')。用 -QaVault <名> 指定（会与占用者串台）、-QaVault none 先不分配，或用 qa/Attach-QaVault.ps1 再附加一个（路径随便）。"
    }
  } else {
    Write-Step "QA 库：$($assignedVault.name) -> $($assignedVault.path)"
  }
} else {
  $assignedVault = @($myVaults | Where-Object { $_.name -eq $QaVault })[0]
  if (-not $assignedVault) {
    $known = @($missingVaults | Where-Object { $_.name -eq $QaVault })
    if ($known.Count -gt 0) { throw "QA 库 $QaVault 登记在 $($known[0].path)，但那个目录不在这台机器上。先把库放到这台机器上再附加：& '$PSScriptRoot/Attach-QaVault.ps1' -Name $QaVault -ExistingDir <路径>（或 -Path <新路径> 从零重建）。" }
    throw "本机没有已附加的 QA 库 $QaVault。已附加：$(if ($myVaults.Count -gt 0) { (@($myVaults) | ForEach-Object { $_.name }) -join ', ' } else { '无' })。用 Attach-QaVault.ps1 附加，或换个 -QaVault。"
  }
  if ($claimedVaults.ContainsKey($QaVault) -and -not $Force) {
    throw "QA 库 $QaVault 已被轨道 $($claimedVaults[$QaVault]) 占用。等它收尾、换个库（Attach-QaVault.ps1 加一个），或 -Force。"
  }
}

$ownConflicts = @()
foreach ($track in @($state.tracks)) {
  if ($track.status -ne 'active') { continue }
  foreach ($mine in @($Owns)) {
    foreach ($theirs in @($track.owns)) {
      if ($mine -eq $theirs) { $ownConflicts += "$mine（与轨道 $($track.slug) 撞）" }
    }
  }
}
if ($ownConflicts.Count -gt 0 -and -not $Force) {
  throw "声明的独占文件与在跑的轨道重叠：`n  $($ownConflicts -join "`n  ")`n改功能切分、等它收尾，或 -Force 明确接受手工解冲突。"
}
$hotTouched = @($Owns | Where-Object { Get-HotFileHit -State $state -File $_ })
$integratorTouched = @($Owns | Where-Object { Get-IntegratorOnlyHit -State $state -File $_ })
if ($integratorTouched.Count -gt 0) {
  Write-Warn2 "这些是单写者文件，功能轨道不该声明独占、更不该改：$($integratorTouched -join ', ')。要改的说法写进 .scratch/<feature>/sync-notes.md，交给收尾轨道。"
}

$plan = [ordered]@{
  slug = $Slug; branch = $Branch; base = $Base; worktree = $worktreePath; deps = $Deps
  qaVault = if ($assignedVault) { $assignedVault.name } else { $null }
  owns = @($Owns); note = $Note
}
if ($DryRun) {
  Write-Step "DRY-RUN 计划：`n$($plan | ConvertTo-Json -Depth 5)"
  return
}

Write-Step "建工作树：$worktreePath（基点 $Base，分支 $Branch）"
$null = Invoke-Git -RepoPath $mainCheckout -GitArgs @('worktree', 'add', '-b', $Branch, $worktreePath, $Base)

$depsState = 'missing'
if ($Deps -eq 'link') {
  $targetNodeModules = Join-Path $mainCheckout 'node_modules'
  if (-not (Test-Path -LiteralPath $targetNodeModules)) { throw "主检出没有 node_modules，无法 link：$targetNodeModules（先在主检出运行 npm ci）" }
  New-Item -ItemType Junction -Path (Join-Path $worktreePath 'node_modules') -Target $targetNodeModules | Out-Null
  Write-Step "依赖：已 junction 到主检出 node_modules（省 78MB）。"
  Write-Warn2 'link 模式两条注意：① node_modules/.vite 缓存共享，别和其它轨道同时跑 vitest；② 收尾**必须**用 Remove-Track.ps1 —— 它会先拆链接再删工作树。直接 git worktree remove / 手工删目录会穿过 junction 把主检出的依赖一起删掉（2026-10-17 真实发生过）。'
} else {
  Write-Step '依赖：npm ci（约 78MB）…'
  Push-Location $worktreePath
  try {
    $null = & npm ci --no-audit --no-fund 2>&1
    if ($LASTEXITCODE -ne 0) { Write-Warn2 "npm ci 退出码 $LASTEXITCODE。工作树建好了，但依赖没装齐；手动补：cd `"$worktreePath`" ; npm ci" }
  } finally { Pop-Location }
}
$depsState = Test-TrackDeps -WorktreePath $worktreePath
if ($depsState -eq 'missing' -or $depsState -eq 'incomplete') {
  Write-Warn2 "依赖状态 $depsState：先运行 npm ci，提交检查需要完整依赖。"
}

$entry = [ordered]@{
  slug = $Slug; branch = $Branch; base = $Base; path = $worktreePath; deps = $Deps
  qaVault = if ($assignedVault) { $assignedVault.name } else { $null }
  owns = @($Owns); note = $Note; createdAt = (Get-Date).ToString('o'); status = 'active'; adopted = $false
}
$state.tracks = @($state.tracks) + @([pscustomobject]$entry)
Write-TrackState -Root $Root -State $state

$pluginDir = $worktreePath
Write-Host ''
Write-Host "[OK] 轨道 $Slug 就绪" -ForegroundColor Green
Write-Host "  工作树   $worktreePath"
Write-Host "  分支     $Branch（基点 $Base）"
Write-Host "  QA 库    $(if ($assignedVault) { "$($assignedVault.name)  $($assignedVault.path)" } else { '未分配' })"
Write-Host "  依赖     $depsState"
Write-Host "  注册表   $statePath"
if ($hotTouched.Count -gt 0) {
  Write-Host "  独占声明 $($hotTouched -join ', ')（已登记，别的轨道开轨道时会被拦）" -ForegroundColor Yellow
}
Write-Host ''
Write-Host '接下来（在新工作树里跑）：'
Write-Host "  cd `"$pluginDir`""
Write-Host '  npm run check'
if ($assignedVault) {
  $vaultName = $assignedVault.name
  $vaultPath = $assignedVault.path
  Write-Host "  & '$PSScriptRoot/Deploy-Plugin.ps1' -VaultName $vaultName -VaultPath '$vaultPath' -BuildDirectory '$pluginDir' -Track $Slug"
  Write-Host "  & '$PSScriptRoot/Run-QaScript.ps1' -Script <旅程>.js -VaultName $vaultName -VaultPath '$vaultPath' -Track $Slug"
}
Write-Host "  收尾：& '$PSScriptRoot/Remove-Track.ps1' -Slug $Slug"
