
$script:RepoRootFromScript = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')).Replace('\', '/').TrimEnd('/')
function Get-HostWorkspaceRoot {
  if ($env:WB_WORKSPACE_ROOT) { return $env:WB_WORKSPACE_ROOT.Replace('\', '/').TrimEnd('/') }
  try {
    $main = Get-MainCheckout -RepoHint $PSScriptRoot
    return (Split-Path -Parent $main).Replace('\', '/').TrimEnd('/')
  } catch {
    return (Split-Path -Parent $script:RepoRootFromScript).Replace('\', '/').TrimEnd('/')
  }
}
function Get-TrackRootDefault {
  if ($env:WB_TRACK_ROOT) { return $env:WB_TRACK_ROOT.Replace('\', '/').TrimEnd('/') }
  $root = (Get-HostWorkspaceRoot) + '/.wb-tree'
  if (Test-Path -LiteralPath "$root/obsidian-home/tracks.json") { return "$root/obsidian-home" }
  return "$root/daily-workbench"
}
function Get-QaVaultRootDefault {
  if ($env:WB_QA_VAULT_ROOT) { return $env:WB_QA_VAULT_ROOT.Replace('\', '/').TrimEnd('/') }
  return (Get-HostWorkspaceRoot)
}
function Get-EvidenceRootDefault {
  if ($env:WB_EVIDENCE_ROOT) { return $env:WB_EVIDENCE_ROOT.Replace('\', '/').TrimEnd('/') }
  $temp = if ($env:TEMP) { $env:TEMP } elseif ($env:TMPDIR) { $env:TMPDIR } else { [System.IO.Path]::GetTempPath() }
  return ([System.IO.Path]::GetFullPath((Join-Path $temp 'daily-workbench-verify'))).Replace('\', '/').TrimEnd('/')
}
function Get-DefaultQaVaults {
  return @(@{ name = 'codex-home-qa'; path = ((Get-QaVaultRootDefault) + '/codex-home-qa') })
}
$script:DefaultHotFiles = @(
  'src/home-view.tsx',
  'styles.css',
  'src/workbench/service.ts',
  'src/workbench/query.ts',
  'src/view/tasks-pane.tsx',
  'src/indexed-source.ts'
)
$script:DefaultIntegratorOnly = @(
  'manifest.json',
  'package.json',
  'README.md',
  'README.en.md',
  'PRODUCT.md',
  'DESIGN.md',
  'SURFACE.md',
  'GLOSSARY.md',
  'docs/adr',
  '.agents/skills/verify-daily-workbench/features'
)
$script:LeaseTtlMinutesDefault = 30

function Get-TrackRoot {
  param([string]$Root)
  if ($Root) { return ($Root.Replace('\', '/').TrimEnd('/')) }
  return (Get-TrackRootDefault)
}

function Get-TrackStatePath {
  param([string]$Root)
  return (Join-Path (Get-TrackRoot -Root $Root) 'tracks.json')
}

function New-TrackState {
  return [ordered]@{
    version           = 1
    updatedAt         = (Get-Date).ToString('o')
    hotFiles          = $script:DefaultHotFiles
    integratorOnly    = $script:DefaultIntegratorOnly
    qaVaults          = (Get-DefaultQaVaults)
    tracks            = @()
  }
}

function Read-TrackState {
  param([string]$Root)
  $path = Get-TrackStatePath -Root $Root
  if (-not (Test-Path -LiteralPath $path)) { return (New-TrackState) }
  try {
    $state = Get-Content -Raw -LiteralPath $path | ConvertFrom-Json
  } catch {
    throw "轨道注册表无法解析（$path）：$($_.Exception.Message)"
  }
  if (-not $state.tracks) { $state | Add-Member -NotePropertyName tracks -NotePropertyValue @() -Force }
  if (-not $state.qaVaults) { $state | Add-Member -NotePropertyName qaVaults -NotePropertyValue (Get-DefaultQaVaults) -Force }
  if (-not $state.hotFiles) { $state | Add-Member -NotePropertyName hotFiles -NotePropertyValue $script:DefaultHotFiles -Force }
  if (-not $state.integratorOnly) { $state | Add-Member -NotePropertyName integratorOnly -NotePropertyValue $script:DefaultIntegratorOnly -Force }
  return $state
}

function Write-TrackState {
  param([string]$Root, $State)
  $rootPath = Get-TrackRoot -Root $Root
  if (-not (Test-Path -LiteralPath $rootPath)) { New-Item -ItemType Directory -Force -Path $rootPath | Out-Null }
  $State.updatedAt = (Get-Date).ToString('o')
  $json = $State | ConvertTo-Json -Depth 8
  Set-Content -LiteralPath (Join-Path $rootPath 'tracks.json') -Value $json -Encoding utf8
}

function Get-MainCheckout {
  param([string]$RepoHint)
  $gitArgs = @('worktree', 'list', '--porcelain')
  $lines = if ($RepoHint) { & git -C $RepoHint @gitArgs 2>$null } else { & git @gitArgs 2>$null }
  foreach ($line in $lines) {
    if ("$line".StartsWith('worktree ')) { return ("$line".Substring(9).Replace('\', '/').TrimEnd('/')) }
  }
  throw '找不到主检出：git worktree list 没有返回任何工作树。'
}

function Invoke-Git {
  param(
    [string]$RepoPath,
    [string[]]$GitArgs,
    [switch]$AllowFailure
  )
  $output = & git -c core.quotepath=false -C $RepoPath @GitArgs 2>&1
  $code = $LASTEXITCODE
  $text = ($output | ForEach-Object { "$_" }) -join "`n"
  if ($code -ne 0 -and -not $AllowFailure) {
    throw "git $($GitArgs -join ' ') 失败（退出码 $code）`n$text"
  }
  return [pscustomobject]@{ ExitCode = $code; Text = $text; Lines = @($output | ForEach-Object { "$_" }) }
}

function Get-WorktreeList {
  param([string]$RepoPath)
  $result = Invoke-Git -RepoPath $RepoPath -GitArgs @('worktree', 'list', '--porcelain')
  $items = New-Object System.Collections.Generic.List[object]
  $current = $null
  foreach ($line in $result.Lines) {
    if ($line.StartsWith('worktree ')) {
      if ($current) { $items.Add($current) }
      $current = [ordered]@{
        path = $line.Substring(9).Replace('\', '/').TrimEnd('/')
        head = ''; branch = ''; detached = $false; bare = $false; locked = $false; prunable = $false
      }
      continue
    }
    if (-not $current) { continue }
    if ($line.StartsWith('HEAD ')) { $current.head = $line.Substring(5) }
    elseif ($line.StartsWith('branch ')) { $current.branch = ($line.Substring(7) -replace '^refs/heads/', '') }
    elseif ($line -eq 'detached') { $current.detached = $true }
    elseif ($line -eq 'bare') { $current.bare = $true }
    elseif ($line -eq 'locked' -or $line.StartsWith('locked ')) { $current.locked = $true }
    elseif ($line -eq 'prunable' -or $line.StartsWith('prunable ')) { $current.prunable = $true }
  }
  if ($current) { $items.Add($current) }
  return $items
}

function Get-TrackEntry {
  param($State, [string]$Slug)
  foreach ($track in @($State.tracks)) {
    if ($track.slug -eq $Slug) { return $track }
  }
  return $null
}

function Get-ChangedFiles {
  param(
    [string]$RepoPath,
    [string]$Base,
    [string]$Branch,
    [switch]$IncludeDirty
  )
  $files = New-Object System.Collections.Generic.HashSet[string]
  if ($Base -and $Branch) {
    $diff = Invoke-Git -RepoPath $RepoPath -GitArgs @('diff', '--name-only', "$Base...$Branch") -AllowFailure
    if ($diff.ExitCode -eq 0) {
      foreach ($line in $diff.Lines) { if ($line.Trim()) { $null = $files.Add($line.Trim()) } }
    }
  }
  if ($IncludeDirty) {
    $status = Invoke-Git -RepoPath $RepoPath -GitArgs @('status', '--porcelain') -AllowFailure
    if ($status.ExitCode -eq 0) {
      foreach ($line in $status.Lines) {
        if (-not $line.Trim()) { continue }
        $name = $line.Substring(3).Trim()
        if ($name -like '* -> *') { $name = ($name -split ' -> ')[-1] }
        $null = $files.Add($name.Trim('"'))
      }
    }
  }
  return @($files)
}

function Get-AheadBehind {
  param([string]$RepoPath, [string]$Base, [string]$Branch)
  if (-not $Base -or -not $Branch) { return [pscustomobject]@{ Behind = $null; Ahead = $null } }
  $result = Invoke-Git -RepoPath $RepoPath -GitArgs @('rev-list', '--left-right', '--count', "$Base...$Branch") -AllowFailure
  if ($result.ExitCode -ne 0) { return [pscustomobject]@{ Behind = $null; Ahead = $null } }
  $parts = ($result.Text.Trim() -split '\s+')
  if ($parts.Count -lt 2) { return [pscustomobject]@{ Behind = $null; Ahead = $null } }
  return [pscustomobject]@{ Behind = [int]$parts[0]; Ahead = [int]$parts[1] }
}

function Get-DirtyCount {
  param([string]$RepoPath)
  $status = Invoke-Git -RepoPath $RepoPath -GitArgs @('status', '--porcelain') -AllowFailure
  if ($status.ExitCode -ne 0) { return -1 }
  return (@($status.Lines | Where-Object { $_.Trim() })).Count
}

function Test-TrackDeps {
  param([string]$WorktreePath)
  $nodeModules = Join-Path $WorktreePath 'node_modules'
  if (-not (Test-Path -LiteralPath $nodeModules)) { return 'missing' }
  $item = Get-Item -LiteralPath $nodeModules -Force
  if ($item.LinkType) { return "link($($item.LinkType))" }
  if (Test-Path -LiteralPath (Join-Path $nodeModules 'vitest/vitest.mjs')) { return 'ready' }
  return 'incomplete'
}

function Get-QaLease {
  param([string]$VaultPath)
  $leasePath = Join-Path ([System.IO.Path]::GetFullPath($VaultPath)) '.qa-lease.json'
  if (-not (Test-Path -LiteralPath $leasePath)) { return $null }
  try { $lease = Get-Content -Raw -LiteralPath $leasePath | ConvertFrom-Json } catch { return $null }
  $age = if ($lease.at) { ([DateTimeOffset]::UtcNow - [DateTimeOffset]$lease.at).TotalMinutes } else { [double]::MaxValue }
  return [pscustomobject]@{ Path = $leasePath; Owner = $lease.owner; Script = $lease.script; At = $lease.at; AgeMinutes = $age; Fresh = ($age -lt $script:LeaseTtlMinutesDefault) }
}

function Get-BuildFingerprint {
  param([string]$VaultPath)
  $path = Join-Path ([System.IO.Path]::GetFullPath($VaultPath)) '.qa-build.json'
  if (-not (Test-Path -LiteralPath $path)) { return $null }
  try { return (Get-Content -Raw -LiteralPath $path | ConvertFrom-Json) } catch { return $null }
}

function Get-PluginFileHash {
  param([string]$PluginDir)
  $mainJs = Join-Path $PluginDir 'main.js'
  if (-not (Test-Path -LiteralPath $mainJs)) { return $null }
  return (Get-FileHash -LiteralPath $mainJs -Algorithm SHA256).Hash
}

function Get-ObsidianCli {
  param([string]$ObsidianCli)
  if ($ObsidianCli -and (Test-Path -LiteralPath $ObsidianCli)) { return $ObsidianCli }
  $candidates = New-Object System.Collections.Generic.List[string]
  if ($env:OBSIDIAN_CLI) { $candidates.Add($env:OBSIDIAN_CLI) }
  $candidates.Add('C:\Program Files\Obsidian\Obsidian.com')
  if ($env:LOCALAPPDATA) { $candidates.Add((Join-Path $env:LOCALAPPDATA 'Obsidian\Obsidian.com')) }
  if ($env:APPDATA) { $candidates.Add((Join-Path $env:APPDATA 'Obsidian\Obsidian.com')) }
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
  }
  $onPath = Get-Command 'Obsidian.com' -ErrorAction SilentlyContinue
  if ($onPath) { return $onPath.Source }
  if ($ObsidianCli) { return $ObsidianCli }
  return 'C:\Program Files\Obsidian\Obsidian.com'
}

function Get-RegisteredVaults {
  param([string]$ObsidianCli)
  $cli = Get-ObsidianCli -ObsidianCli $ObsidianCli
  if (-not (Test-Path -LiteralPath $cli)) { return @() }
  $out = & $cli 'vaults' 2>$null
  return @($out | ForEach-Object { "$_".Trim() } | Where-Object { $_ -and $_ -notlike '*Unknown*' })
}

function Get-AttachedQaVaults {
  param($State)
  return @(@($State.qaVaults) | Where-Object { $_.path -and (Test-Path -LiteralPath $_.path) })
}

function Get-QaVaultEntry {
  param($State, [string]$Name)
  foreach ($vault in @($State.qaVaults)) {
    if ($vault.name -eq $Name) { return $vault }
  }
  return $null
}

function Resolve-QaVaultPath {
  param($State, [string]$Name, [string]$Path)
  if ($Path) { return ([System.IO.Path]::GetFullPath($Path)).Replace('\', '/').TrimEnd('/') }
  $entry = Get-QaVaultEntry -State $State -Name $Name
  if ($entry) { return $entry.path }
  return ((Get-QaVaultRootDefault) + '/' + $Name)
}

function Assert-OutsideRepo {
  param([string]$CandidatePath, [string]$RepoRoot, [string]$Label = '路径')
  $candidate = [System.IO.Path]::GetFullPath($CandidatePath).Replace('\', '/').TrimEnd('/')
  $root = [System.IO.Path]::GetFullPath($RepoRoot).Replace('\', '/').TrimEnd('/')
  if ($candidate -eq $root -or $candidate.StartsWith($root + '/')) {
    throw "$Label 不能落在仓库检出内（$root）：$candidate"
  }
  return $candidate
}

function Test-Slug {
  param([string]$Slug)
  if (-not $Slug) { return $false }
  return ($Slug -match '^[a-z0-9][a-z0-9._-]*$')
}

function Get-HotFileHit {
  param($State, [string]$File)
  $needle = $File.Replace('\', '/')
  foreach ($hot in @($State.hotFiles)) {
    if ($needle -eq $hot -or $needle.StartsWith("$hot/")) { return $hot }
    if ($hot -match '\.tsx?$' -and ($needle -replace '\.tsx?$', '.ts') -eq ($hot -replace '\.tsx?$', '.ts')) { return $needle }
  }
  return $null
}

function Get-IntegratorOnlyHit {
  param($State, [string]$File)
  $needle = $File.Replace('\', '/')
  foreach ($owned in @($State.integratorOnly)) {
    if ($needle -eq $owned -or $needle.StartsWith("$owned/")) { return $owned }
  }
  return $null
}

function Format-ShortHash {
  param([string]$Hash, [int]$Length = 7)
  if (-not $Hash) { return 'n/a' }
  $text = "$Hash"
  if ($text.Length -le $Length) { return $text }
  return $text.Substring(0, $Length)
}

function Test-QaBuildFingerprint {
  param(
    [string]$VaultPath,
    [string]$Track,
    [string]$HeadCommit,
    [switch]$RequireFingerprint
  )
  $build = Get-BuildFingerprint -VaultPath $VaultPath
  $findings = New-Object System.Collections.Generic.List[string]
  if (-not $build) {
    if ($Track -or $RequireFingerprint) {
      $findings.Add('库里没有构建指纹（.qa-build.json）：无法确认装的是谁的构建；部署一次（Deploy-Plugin.ps1 -Track <轨道>）就会写')
    }
    return [pscustomobject]@{ Ok = ($findings.Count -eq 0); Findings = @($findings); Build = $null; Message = (@($findings) -join '；') }
  }
  if ($Track -and $build.track -and $build.track -ne $Track) {
    $findings.Add("库里的构建属于轨道 $($build.track)")
  }
  if ($HeadCommit -and $build.commit -and $build.commit -ne $HeadCommit) {
    $findings.Add("库里是 $(Format-ShortHash $build.commit)，当前检出是 $(Format-ShortHash $HeadCommit)（部署后又提交过，或被别人覆盖）")
  }
  $message = if ($findings.Count -gt 0) { "构建指纹不符：$($findings -join '；')。先重新部署再跑，否则失败可能是别的构建造成的。" } else { '' }
  return [pscustomobject]@{ Ok = ($findings.Count -eq 0); Findings = @($findings); Build = $build; Message = $message }
}
