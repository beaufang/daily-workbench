param(
  [Parameter(Mandatory=$true)][string]$Slug,
  [string]$Root,
  [switch]$Execute,
  [switch]$KeepBranch,
  [switch]$Force
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'track-lib.ps1')

function Write-Step { param([string]$Text) Write-Host "[track] $Text" }
function Write-Warn2 { param([string]$Text) Write-Warning $Text }

$trackRoot = Get-TrackRoot -Root $Root
$state = Read-TrackState -Root $Root
$mainCheckout = Get-MainCheckout -RepoHint $PSScriptRoot
$track = Get-TrackEntry -State $state -Slug $Slug
if (-not $track) {
  $orphanPath = (Join-Path $trackRoot $Slug).Replace('\', '/')
  $hint = if (Test-Path -LiteralPath $orphanPath) { "目录还在：$orphanPath（这是没登记的遗留工作树；确认后在主检出跑 git worktree remove 并清掉）" } else { '注册表与磁盘都没有它。' }
  throw "轨道表里没有 $Slug。$hint"
}

Write-Host ''
Write-Host "收轨道 $Slug（$($track.branch) @ $($track.path)）" -ForegroundColor Cyan
$blockers = New-Object System.Collections.Generic.List[string]

$trackedPath = [System.IO.Path]::GetFullPath($track.path).Replace('\', '/').TrimEnd('/')
$null = Assert-OutsideRepo -CandidatePath $trackedPath -RepoRoot $mainCheckout -Label '工作树路径'
$registeredWorktree = @(Get-WorktreeList -RepoPath $mainCheckout | Where-Object { $_.path -eq $trackedPath })
$worktreeAlive = Test-Path -LiteralPath $trackedPath
if ($worktreeAlive -and ($registeredWorktree.Count -ne 1 -or $registeredWorktree[0].branch -ne $track.branch)) {
  throw "该路径未登记为当前仓库与分支的工作树：$trackedPath"
}
if ($worktreeAlive -and (Get-Item -LiteralPath $trackedPath -Force).LinkType) {
  throw "工作树路径是链接：$trackedPath"
}
if (-not $worktreeAlive) {
  Write-Step '工作树已不在磁盘上（可能是手动删的）——只清理分支与登记。'
} else {
  $status = Invoke-Git -RepoPath $track.path -GitArgs @('status', '--porcelain') -AllowFailure
  $dirty = @($status.Lines | Where-Object { $_.Trim() })
  if ($dirty.Count -gt 0) {
    Write-Host "[WARN] 工作树有 $($dirty.Count) 处未提交改动：" -ForegroundColor Yellow
    $dirty | Select-Object -First 12 | ForEach-Object { Write-Host "       $_" }
    if ($dirty.Count -gt 12) { Write-Host "       …（共 $($dirty.Count) 处）" }
    $blockers.Add("未提交改动 $($dirty.Count) 处（先提交或确认丢弃：git -C '$($track.path)' status）")
  } else {
    Write-Step '工作树干净。'
  }
}

$ab = Get-AheadBehind -RepoPath $mainCheckout -Base $track.base -Branch $track.branch
if ($null -ne $ab.Ahead -and $ab.Ahead -gt 0) {
  Write-Host "[WARN] 相对 $($track.base) 还有 $($ab.Ahead) 个未合并提交：" -ForegroundColor Yellow
  $log = Invoke-Git -RepoPath $mainCheckout -GitArgs @('log', '--oneline', '-5', "$($track.base)..$($track.branch)") -AllowFailure
  $log.Lines | ForEach-Object { Write-Host "       $_" }
  $blockers.Add("未合并提交 $($ab.Ahead) 个（合并进集成分支，或明确丢弃）")
} else {
  Write-Step "相对 $($track.base) 没有未合并提交。"
}

if ($track.qaVault) {
  $vault = @($state.qaVaults | Where-Object { $_.name -eq $track.qaVault })[0]
  if ($vault) {
    $lease = Get-QaLease -VaultPath $vault.path
    if ($lease -and $lease.Fresh) { throw "QA 库 $($track.qaVault) 有活跃租约，请等验收结束。" }
    $build = Get-BuildFingerprint -VaultPath $vault.path
    if ($build -and $build.track -eq $Slug) { Write-Step "QA 库 $($track.qaVault) 里还装着本轨道的构建；下一条轨道部署时会覆盖。" }
  }
}

$canDeleteBranch = ($null -ne $ab.Ahead -and $ab.Ahead -eq 0)
$actions = New-Object System.Collections.Generic.List[string]
if ($worktreeAlive) { $actions.Add("git worktree remove '$($track.path)'") }
if (-not $KeepBranch) {
  if ($canDeleteBranch) { $actions.Add("git branch -d $($track.branch)（已合并，安全）") }
  else { $actions.Add("分支 $($track.branch) 有未合并提交：默认保留；确认丢弃用 -Force") }
}
$actions.Add("从轨道表移除 $Slug（记入 closed 历史）")

Write-Host ''
Write-Host '计划：'
$actions | ForEach-Object { Write-Host "  - $_" }
if ($blockers.Count -gt 0) {
  Write-Host ''
  Write-Host '阻塞项：' -ForegroundColor Yellow
  $blockers | ForEach-Object { Write-Host "  ! $_" -ForegroundColor Yellow }
}

if (-not $Execute) {
  Write-Host ''
  Write-Host '这是演练（默认）。确认后加 -Execute 真收。' -ForegroundColor Cyan
  return
}
if ($blockers.Count -gt 0 -and -not $Force) {
  throw "有 $($blockers.Count) 项阻塞（未提交 / 未合并）。处理掉它们，或确认要丢弃时加 -Force。"
}
if ($blockers.Count -gt 0 -and $Force) { Write-Warn2 '-Force：明确接受丢弃上面列出的改动/提交。' }

if ($worktreeAlive) {
  $nodeModules = Join-Path $trackedPath 'node_modules'
  if (Test-Path -LiteralPath $nodeModules) {
    $item = Get-Item -LiteralPath $nodeModules -Force
    if ($item.LinkType) {
      [System.IO.Directory]::Delete($nodeModules)
      Write-Step "已拆依赖链接：$nodeModules"
    }
  }
  $null = Invoke-Git -RepoPath $mainCheckout -GitArgs @('worktree', 'remove', '--force', $trackedPath)
  Write-Step "工作树已拆除：$trackedPath"
}
if ((Test-Path -LiteralPath $trackedPath) -or @(Get-WorktreeList -RepoPath $mainCheckout | Where-Object { $_.path -eq $trackedPath }).Count -gt 0) {
  throw "工作树仍在磁盘或 Git 登记中：$trackedPath"
}

$branchKept = $true
if (-not $KeepBranch -and $canDeleteBranch) {
  $del = Invoke-Git -RepoPath $mainCheckout -GitArgs @('branch', '-d', $track.branch) -AllowFailure
  if ($del.ExitCode -eq 0) { Write-Step "分支已删除：$($track.branch)"; $branchKept = $false }
  else { Write-Warn2 "分支删除失败（多半是未合并，git branch -d 会拒绝）：$($del.Text)" }
}
if ($branchKept) { Write-Step "分支保留：git branch -D $($track.branch)（确认丢弃时用 -D）" }

$closed = if ($state.PSObject.Properties['closed']) { @($state.closed) } else { @() }
$closedEntry = [pscustomobject]@{
  slug = $track.slug; branch = $track.branch; base = $track.base; path = $track.path
  note = $track.note; createdAt = $track.createdAt; closedAt = (Get-Date).ToString('o')
  aheadAtClose = $ab.Ahead; branchKept = $branchKept
}
$state | Add-Member -NotePropertyName closed -NotePropertyValue (@($closed) + @($closedEntry)) -Force
$state.tracks = @(@($state.tracks) | Where-Object { $_.slug -ne $Slug })
Write-TrackState -Root $Root -State $state
Write-Host ''
Write-Host "[OK] 轨道 $Slug 已收（历史留在轨道表的 closed 里）" -ForegroundColor Green
