param(
  [string]$Root,
  [string]$Base = 'main',
  [string]$ObsidianCli = 'C:\Program Files\Obsidian\Obsidian.com',
  [switch]$Json
)
$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot 'track-lib.ps1')

$fails = New-Object System.Collections.Generic.List[string]
$warns = New-Object System.Collections.Generic.List[string]
$oks = New-Object System.Collections.Generic.List[string]

$trackRoot = Get-TrackRoot -Root $Root
$statePath = Get-TrackStatePath -Root $Root
$state = Read-TrackState -Root $Root
$mainCheckout = Get-MainCheckout -RepoHint $PSScriptRoot
$worktrees = Get-WorktreeList -RepoPath $mainCheckout
$registeredPaths = @{}
foreach ($track in @($state.tracks)) { $registeredPaths[$track.path] = $track.slug }

$rows = New-Object System.Collections.Generic.List[object]
foreach ($track in @($state.tracks)) {
  $row = [ordered]@{
    slug = $track.slug; branch = $track.branch; base = $track.base; path = $track.path
    status = $track.status; deps = 'n/a'; ahead = $null; behind = $null; dirty = $null
    worktree = 'ok'; qaVault = $track.qaVault; owns = @($track.owns); files = @()
    hotFiles = @(); integratorFiles = @()
  }
  $exists = Test-Path -LiteralPath $track.path
  if (-not $exists) {
    $row.worktree = 'missing'
    $warns.Add("轨道 $($track.slug)：工作树不在了（$($track.path)）——手动删过？用 Remove-Track.ps1 收尾登记。")
  } else {
    $row.deps = Test-TrackDeps -WorktreePath $track.path
    $row.dirty = Get-DirtyCount -RepoPath $track.path
    $ab = Get-AheadBehind -RepoPath $mainCheckout -Base $track.base -Branch $track.branch
    $row.ahead = $ab.Ahead; $row.behind = $ab.Behind
    $fileSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($file in @(Get-ChangedFiles -RepoPath $mainCheckout -Base $track.base -Branch $track.branch)) { $null = $fileSet.Add($file) }
    foreach ($file in @(Get-ChangedFiles -RepoPath $track.path -IncludeDirty)) { $null = $fileSet.Add($file) }
    $row.files = @($fileSet)
    foreach ($file in $row.files) {
      $hot = Get-HotFileHit -State $state -File $file
      if ($hot) { $row.hotFiles += $file }
      $solo = Get-IntegratorOnlyHit -State $state -File $file
      if ($solo) { $row.integratorFiles += $file }
    }
    $wt = $worktrees | Where-Object { $_.path -eq $track.path }
    if ($wt -and $wt.branch -ne $track.branch) {
      $warns.Add("轨道 $($track.slug)：工作树现在停在 '$($wt.branch)'，登记的是 '$($track.branch)'。")
    }
  }
  if ($row.integratorFiles.Count -gt 0) {
    $fails.Add("轨道 $($track.slug) 改了单写者文件：$($row.integratorFiles -join ', ')（这些只该由收尾轨道改）")
  }
  $rows.Add([pscustomobject]$row)
}

$collisions = @{}
$fileToTracks = @{}
foreach ($row in $rows) {
  if ($row.status -ne 'active' -or $row.worktree -eq 'missing') { continue }
  foreach ($file in $row.files) {
    if (-not $fileToTracks.ContainsKey($file)) { $fileToTracks[$file] = New-Object System.Collections.Generic.List[string] }
    $fileToTracks[$file].Add($row.slug)
  }
}
foreach ($file in $fileToTracks.Keys) {
  $owners = @($fileToTracks[$file])
  if ($owners.Count -lt 2) { continue }
  $collisions[$file] = $owners
  $isHot = Get-HotFileHit -State $state -File $file
  if ($isHot) {
    $fails.Add("热点文件被两条轨道同时改：$file <- $($owners -join ', ')")
  } else {
    $warns.Add("两条轨道改了同一文件：$file <- $($owners -join ', ')（不同区域通常能自动合并，改前先看清对方动过什么）")
  }
}
$ownMap = @{}
foreach ($row in $rows) {
  if ($row.status -ne 'active') { continue }
  foreach ($owned in $row.owns) {
    if (-not $ownMap.ContainsKey($owned)) { $ownMap[$owned] = New-Object System.Collections.Generic.List[string] }
    $ownMap[$owned].Add($row.slug)
  }
}
foreach ($owned in $ownMap.Keys) {
  if (@($ownMap[$owned]).Count -ge 2) { $fails.Add("两条轨道声明了同一个独占文件：$owned <- $(@($ownMap[$owned]) -join ', ')") }
}
foreach ($row in $rows) {
  if ($row.status -ne 'active' -or $row.worktree -eq 'missing') { continue }
  foreach ($file in $row.hotFiles) {
    if (@($row.owns) -notcontains $file) {
      $warns.Add("轨道 $($row.slug) 改了热点文件但没声明独占：$file（别人开轨道时不会被拦）")
    }
  }
}

$registeredVaults = Get-RegisteredVaults -ObsidianCli $ObsidianCli
$vaultViews = New-Object System.Collections.Generic.List[object]
foreach ($vault in @($state.qaVaults)) {
  $attached = Test-Path -LiteralPath $vault.path
  $view = [ordered]@{ name = $vault.name; path = $vault.path; attached = $attached; registered = ($registeredVaults -contains $vault.name); lease = $null; build = $null; mismatch = $false }
  if (-not $attached) {
    $warns.Add("QA 库 $($vault.name) 的目录不在这台机器上（$($vault.path)）：先用 `& qa/Attach-QaVault.ps1 -Name $($vault.name)` 附加（-ExistingDir 指到库目录，或 -Path 换个路径从零重建）。")
    $vaultViews.Add([pscustomobject]$view)
    continue
  }
  $lease = Get-QaLease -VaultPath $vault.path
  if ($lease) { $view.lease = "pid=$($lease.Owner) script=$($lease.Script) age=$([math]::Round($lease.AgeMinutes,1))m fresh=$($lease.Fresh)" }
  $build = Get-BuildFingerprint -VaultPath $vault.path
  if ($build) {
    $sha = if ($build.sha256) { "$($build.sha256)".Substring(0, 12) } else { 'n/a' }
    $view.build = "$($build.track) @ $($build.branch) $($build.commit) sha=$sha $($build.at)"
    $owner = @($rows | Where-Object { $_.qaVault -eq $vault.name -and $_.status -eq 'active' })
    foreach ($row in $owner) {
      if ($build.track -and $build.track -ne $row.slug) {
        $warns.Add("QA 库 $($vault.name) 现在装的是轨道 $($build.track) 的构建，但登记给轨道 $($row.slug)。跑旅程前重新部署，否则失败可能是别人的构建造成的。")
        $view.mismatch = $true
      } elseif ($build.commit) {
        $head = Invoke-Git -RepoPath $mainCheckout -GitArgs @('rev-parse', $row.branch) -AllowFailure
        if ($head.ExitCode -eq 0 -and $head.Text.Trim() -ne $build.commit) {
          $warns.Add("轨道 $($row.slug) 部署后又有新提交（库内 $($build.commit.Substring(0,7)) vs 分支 $($head.Text.Trim().Substring(0,7))）——部署的是旧构建。")
          $view.mismatch = $true
        }
      }
    }
  } elseif ($registeredVaults -contains $vault.name) {
    $warns.Add("QA 库 $($vault.name) 没有构建指纹记录（可能是老版本部署脚本留下的）。重新部署一次就会写。")
  }
  if (-not ($registeredVaults -contains $vault.name)) {
    $warns.Add("QA 库 $($vault.name) 不在 Obsidian 已注册列表里，CLI 驱动不了它。")
  }
  $vaultViews.Add([pscustomobject]$view)
}

$unregistered = New-Object System.Collections.Generic.List[object]
foreach ($wt in $worktrees) {
  if ($registeredPaths.ContainsKey($wt.path)) { continue }
  $isMain = ($wt.path -eq $mainCheckout)
  $ab = if ($wt.branch -and -not $isMain) { Get-AheadBehind -RepoPath $mainCheckout -Base $Base -Branch $wt.branch } else { [pscustomobject]@{ Behind = $null; Ahead = $null } }
  $unregistered.Add([pscustomobject]@{
    path = $wt.path; branch = $wt.branch; main = $isMain; ahead = $ab.Ahead; behind = $ab.Behind
    dirty = if ($isMain) { Get-DirtyCount -RepoPath $wt.path } else { $null }
  })
}

if ($Json) {
  [pscustomobject]@{
    tracks = $rows; collisions = $collisions; qaVaults = $vaultViews
    unregistered = $unregistered; fails = @($fails); warns = @($warns); statePath = $statePath
  } | ConvertTo-Json -Depth 8
  if ($fails.Count -gt 0) { exit 1 }
  exit 0
}

Write-Host ''
Write-Host "轨道看板（注册表 $statePath）" -ForegroundColor Cyan
if (@($state.tracks).Count -eq 0) {
  Write-Host '  注册表里还没有轨道。开一条：& qa/New-Track.ps1 -Slug <名字> -Note "<做什么>"'
}
foreach ($row in $rows) {
  $flag = if ($row.status -ne 'active') { 'inactive' } elseif ($row.worktree -eq 'missing') { 'MISSING' } else { 'active' }
  $ab = if ($null -ne $row.ahead) { "ahead $($row.ahead) / behind $($row.behind)" } else { 'n/a' }
  Write-Host ("  {0,-16} {1,-34} {2,-14} dirty={3,-4} deps={4,-9} qa={5}" -f $row.slug, $row.branch, $flag, $row.dirty, $row.deps, $row.qaVault)
  Write-Host ("  {0,-16} base={1}  {2}  files={3}" -f '', $row.base, $ab, $row.files.Count)
  foreach ($file in $row.files) {
    $display = $file
    $mark = if ($row.owns -contains $file) { '  [自己独占]' } elseif ($collisions.ContainsKey($file)) { '  [撞车]' } elseif ($row.hotFiles -contains $file) { '  [热点未声明]' } else { '' }
    Write-Host ("      {0}{1}" -f $display, $mark)
  }
}
if ($unregistered.Count -gt 0) {
  Write-Host ''
  Write-Host '未登记的工作树：' -ForegroundColor Cyan
  foreach ($wt in $unregistered) {
    $label = if ($wt.main) { '主检出' } else { '未登记' }
    $ab = if ($null -ne $wt.ahead) { "ahead $($wt.ahead) / behind $($wt.behind) vs $Base" } else { '' }
    $dirtyText = if ($wt.main -and $null -ne $wt.dirty) { "dirty=$($wt.dirty)（用户笔记与在建改动，属正常，别算进轨道）" } else { '' }
    Write-Host ("  [{0}] {1}  {2}  {3} {4}" -f $label, $wt.branch, $wt.path, $ab, $dirtyText)
    if (-not $wt.main) { Write-Host ("       想纳入看板：& qa/New-Track.ps1 -Slug <名字> -Adopt -Path '{0}'" -f $wt.path) }
  }
}
Write-Host ''
Write-Host 'QA 库：' -ForegroundColor Cyan
foreach ($view in $vaultViews) {
  Write-Host ("  {0,-16} attached={1,-6} registered={2,-6} {3}" -f $view.name, $view.attached, $view.registered, $view.path)
  if ($view.lease) { Write-Host ("      租约  {0}" -f $view.lease) }
  if ($view.build) { Write-Host ("      构建  {0}" -f $view.build) }
}
Write-Host ''
foreach ($line in $fails) { Write-Host "[FAIL] $line" -ForegroundColor Red }
foreach ($line in $warns) { Write-Host "[WARN] $line" -ForegroundColor Yellow }
if ($fails.Count -eq 0 -and $warns.Count -eq 0) { Write-Host '[OK] 没有发现撞车。' -ForegroundColor Green }
if ($fails.Count -gt 0) { exit 1 }
exit 0
