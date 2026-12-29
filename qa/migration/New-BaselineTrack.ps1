#requires -Version 7.3
param(
  [string]$Commit,
  [string]$Slug,
  [string]$QaVault,
  [string]$Source,
  [string]$Note,
  [switch]$NoBuild,
  [switch]$Sync,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
. (Resolve-Path (Join-Path $PSScriptRoot '../track-lib.ps1')).Path

$syncDirs = @('qa', '.agents/skills/verify-daily-workbench')
$robocopy = Join-Path $env:SystemRoot 'System32/robocopy.exe'
$sourcePath = if ($Source) { [System.IO.Path]::GetFullPath($Source).Replace('\', '/') } else { (Get-Location).Path.Replace('\', '/') }
$state = Read-TrackState
$sourceEntry = @($state.tracks | Where-Object { $_.path -eq $sourcePath })[0]
if (-not $sourceEntry) { throw "当前目录不是登记的轨道工作树：$sourcePath（用 -Source 指定候选轨道的工作树）" }
if (-not $Slug) { $Slug = $sourceEntry.slug + '-old' }
if (-not $QaVault) { $QaVault = $sourceEntry.qaVault }
if (-not $QaVault) { throw '候选轨道没有分配合成测试库，请用 -QaVault 指定' }
if (-not $Note) { $Note = "Baseline copy of $Commit for migration acceptance; QA scripts synced from track $($sourceEntry.slug)" }
if ($Sync) {
  $target = Get-TrackEntry -State $state -Slug $(if ($Slug) { $Slug } else { $sourceEntry.slug + '-old' })
  if (-not $target) { throw '没有可同步的基线轨道，先不带 -Sync 运行' }
  $targetPath = $target.path
  foreach ($dir in $syncDirs) {
    & $robocopy (Join-Path $sourcePath $dir) (Join-Path $targetPath $dir) /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "同步 $dir/ 失败：robocopy 退出码 $LASTEXITCODE" }
  }
  $null = & git -C $targetPath add -A qa .agents
  $status = (& git -C $targetPath status --porcelain)
  if ($status) {
    $null = & git -C $targetPath commit -q -m 'test(qa): sync QA scripts onto the baseline'
    if ($LASTEXITCODE) { throw '基线轨道提交 QA 脚本失败（提交钩子会跑 npm run check）' }
  }
  if (-not $NoBuild) {
    Push-Location $targetPath
    try { npm run build 2>&1 | Select-Object -Last 1 | Write-Host; if ($LASTEXITCODE) { throw '基线轨道构建失败' } } finally { Pop-Location }
  }
  [ordered]@{ slug = $target.slug; path = $targetPath; commit = (& git -C $targetPath rev-parse --short HEAD).Trim(); synced = [bool]$status } | ConvertTo-Json -Compress | Write-Host
  return
}
$commitSha = ('' + (& git -C $sourcePath rev-parse --verify --quiet ($Commit + '^{commit}'))).Trim()
if (-not $commitSha) { throw "提交不存在：$Commit" }
$branch = 'track/' + $Slug
$branchHead = ('' + (& git -C $sourcePath rev-parse --verify --quiet ('refs/heads/' + $branch))).Trim()
if ($branchHead) {
  $outsideQa = @(& git -C $sourcePath diff --name-only ($commitSha + '..' + $branchHead) -- . ':(exclude)qa').Where({ $_ })
  if ($outsideQa.Count) { throw "分支 $branch 含 qa/ 之外的改动，不覆盖；先 Remove-Track.ps1 收掉或换 -Slug" }
  $null = & git -C $sourcePath branch -D $branch
  if ($LASTEXITCODE) { throw "无法删除旧的基线分支 $branch" }
}
$plan = [ordered]@{ slug = $Slug; base = $commitSha.Substring(0, 7); source = $sourceEntry.slug; qaVault = $QaVault; syncQaFrom = $sourcePath; build = -not $NoBuild; replacedBranch = $branchHead }
if ($DryRun) { $plan | ConvertTo-Json -Depth 3 | Write-Host; return }

& (Join-Path $PSScriptRoot '../New-Track.ps1') -Slug $Slug -Base $commitSha -Deps install -QaVault $QaVault -Force -Note $Note | Out-Null
$state = Read-TrackState
$target = Get-TrackEntry -State $state -Slug $Slug
if (-not $target) { throw "轨道 $Slug 创建后未登记" }
$targetPath = $target.path
foreach ($dir in $syncDirs) {
  & $robocopy (Join-Path $sourcePath $dir) (Join-Path $targetPath $dir) /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "同步 $dir/ 失败：robocopy 退出码 $LASTEXITCODE" }
}
$null = & git -C $targetPath add -A qa .agents
$message = "test(qa): sync QA scripts onto the baseline at $($commitSha.Substring(0, 7))"
$null = & git -C $targetPath commit -q -m $message
if ($LASTEXITCODE) { throw '基线轨道提交 QA 脚本失败（提交钩子会跑 npm run check）' }
if (-not $NoBuild) {
  Push-Location $targetPath
  try {
    npm run build 2>&1 | Select-Object -Last 1 | Write-Host
    if ($LASTEXITCODE) { throw '基线轨道构建失败' }
  } finally { Pop-Location }
}
[ordered]@{ slug = $Slug; path = $targetPath; commit = (& git -C $targetPath rev-parse --short HEAD).Trim(); qaVault = $QaVault; built = -not $NoBuild } | ConvertTo-Json -Compress | Write-Host
