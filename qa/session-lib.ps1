#requires -Version 7.3
$script:QaSessionRepoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')).Replace('\', '/').TrimEnd('/')

function Resolve-QaFullPath {
  param([Parameter(Mandatory=$true)][string]$Path)
  $full = [System.IO.Path]::GetFullPath($Path).Replace('\', '/').TrimEnd('/')
  $cursor = $full
  $suffix = New-Object System.Collections.Generic.List[string]
  for ($depth = 0; $depth -lt 64 -and $cursor; $depth++) {
    if (Test-Path -LiteralPath $cursor) {
      $item = Get-Item -LiteralPath $cursor -Force
      if ($item.LinkType -and $item.Target) {
        $target = @($item.Target)[0]
        if (-not [System.IO.Path]::IsPathRooted($target)) { $target = Join-Path (Split-Path -Parent $cursor) $target }
        $resolved = [System.IO.Path]::GetFullPath($target)
        for ($i = $suffix.Count - 1; $i -ge 0; $i--) { $resolved = Join-Path $resolved $suffix[$i] }
        if ($resolved.Replace('\', '/').TrimEnd('/') -eq $full) { throw "循环路径别名：$Path" }
        return (Resolve-QaFullPath -Path $resolved)
      }
    }
    $parent = Split-Path -Parent $cursor
    if (-not $parent -or $parent -eq $cursor) { break }
    $suffix.Add((Split-Path -Leaf $cursor))
    $cursor = $parent
  }
  return $full
}

function Assert-QaVaultPath {
  param(
    [Parameter(Mandatory=$true)][string]$VaultPath,
    [string]$RepoRoot = $script:QaSessionRepoRoot
  )
  $candidate = Resolve-QaFullPath -Path $VaultPath
  $roots = New-Object System.Collections.Generic.List[string]
  $roots.Add((Resolve-QaFullPath -Path $RepoRoot))
  $worktrees = & git -C $RepoRoot worktree list --porcelain 2>$null
  if ($LASTEXITCODE -eq 0) {
    foreach ($line in $worktrees) {
      if ("$line".StartsWith('worktree ')) { $roots.Add((Resolve-QaFullPath -Path ("$line".Substring(9)))) }
    }
  }
  $comparison = if ([System.IO.Path]::DirectorySeparatorChar -eq '\') { [System.StringComparison]::OrdinalIgnoreCase } else { [System.StringComparison]::Ordinal }
  foreach ($root in $roots) {
    if ($candidate.Equals($root, $comparison) -or $candidate.StartsWith($root + '/', $comparison)) {
      throw "Refusing to operate inside a repository checkout ($root). Use an independent synthetic test vault."
    }
  }
  $directory = $candidate
  while ($directory) {
    if (Test-Path -LiteralPath (Join-Path $directory '.git')) {
      throw "Refusing to operate inside a repository checkout ($directory). Use an independent synthetic test vault."
    }
    $parent = Split-Path -Parent $directory
    if ($parent -eq $directory) { break }
    $directory = $parent
  }
  return $candidate
}

function Enter-QaLease {
  param(
    [Parameter(Mandatory=$true)][string]$VaultPath,
    [string]$OwnerLabel = 'qa-session',
    [string]$Track,
    [int]$LeaseTtlMinutes = 30,
    [switch]$Force
  )
  $vault = Assert-QaVaultPath -VaultPath $VaultPath
  if (-not (Test-Path -LiteralPath $vault -PathType Container)) { throw "测试库目录不存在：$vault" }
  $lockPath = Join-Path $vault '.qa-session.lock'
  $leasePath = Join-Path $vault '.qa-lease.json'
  try {
    $stream = [System.IO.File]::Open($lockPath, [System.IO.FileMode]::OpenOrCreate, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::Read)
  } catch {
    throw "测试库已有活跃会话，无法取得独占租约：$vault。-Force 不能抢占仍持有文件锁的进程。"
  }
  try {
    if (Test-Path -LiteralPath $leasePath) {
      try { $existing = Get-Content -Raw -LiteralPath $leasePath | ConvertFrom-Json -ErrorAction Stop } catch { throw "测试库租约无法解析：$leasePath。先确认没有其他驱动者。" }
      $age = if ($existing.at) { ([datetimeoffset]::UtcNow - [datetimeoffset]$existing.at).TotalMinutes } else { 0 }
      if ($age -lt $LeaseTtlMinutes -and -not $Force) { throw "测试库已被占用：$($existing | ConvertTo-Json -Compress)。确认原驱动者已经结束后才可用 -Force。" }
      if ($Force) { Write-Warning '覆盖已失去文件锁的租约元数据。' }
    }
    $token = [guid]::NewGuid().ToString('n')
    @{ token = $token; owner = "pid=$PID"; host = $env:COMPUTERNAME; script = $OwnerLabel; track = $Track; at = (Get-Date).ToUniversalTime().ToString('o') } |
      ConvertTo-Json -Compress | Set-Content -LiteralPath $leasePath -Encoding utf8
    return [pscustomobject]@{ Stream = $stream; Path = $lockPath; LeasePath = $leasePath; Token = $token; VaultPath = $vault }
  } catch {
    $stream.Dispose()
    throw
  }
}

function Assert-QaParentLease($Lease, [string]$VaultPath) {
  $vault = Assert-QaVaultPath -VaultPath $VaultPath
  if ($vault -ne $Lease.VaultPath -or !$Lease.Stream.CanWrite -or !$Lease.Token) { throw '无效的父会话租约' }
  $current = Get-Content -Raw -LiteralPath (Join-Path $vault '.qa-lease.json') | ConvertFrom-Json
  if ($current.token -cne $Lease.Token -or $current.owner -ne "pid=$PID") { throw '父会话不持有该测试库' }
}

function Exit-QaLease {
  param($Lease)
  if (-not $Lease) { return }
  try {
    if (Test-Path -LiteralPath $Lease.LeasePath) {
      $current = Get-Content -Raw -LiteralPath $Lease.LeasePath | ConvertFrom-Json -ErrorAction Stop
      if ($current.token -eq $Lease.Token) { Remove-Item -LiteralPath $Lease.LeasePath -Force }
      else { Write-Warning '租约所有者已变化，保留其元数据。' }
    }
  } finally {
    $Lease.Stream.Dispose()
  }
}

function Test-QaArtifactMatch {
  param([Parameter(Mandatory=$true)][string]$BuildDirectory, [Parameter(Mandatory=$true)][string]$VaultPath)
  $vault = Assert-QaVaultPath -VaultPath $VaultPath
  $findings = New-Object System.Collections.Generic.List[string]
  $hashes = [ordered]@{}
  foreach ($name in @('main.js', 'manifest.json', 'styles.css')) {
    $built = Join-Path $BuildDirectory $name
    $deployed = Join-Path $vault ".obsidian/plugins/daily-workbench/$name"
    if (-not (Test-Path -LiteralPath $built -PathType Leaf)) { $findings.Add("缺少构建产物：$name"); continue }
    if (-not (Test-Path -LiteralPath $deployed -PathType Leaf)) { $findings.Add("缺少已部署产物：$name"); continue }
    $hash = (Get-FileHash -LiteralPath $built -Algorithm SHA256).Hash
    $hashes[$name] = $hash
    if ($hash -ne (Get-FileHash -LiteralPath $deployed -Algorithm SHA256).Hash) { $findings.Add("部署产物与当前构建不一致：$name") }
  }
  return [pscustomobject]@{ Ok = ($findings.Count -eq 0); Findings = @($findings); Hashes = $hashes; Message = (@($findings) -join '；') }
}

function ConvertFrom-QaEvalOutput {
  param([AllowEmptyString()][string]$Output, [string]$Label = 'eval', [switch]$TimedOut)
  try {
    if ($TimedOut) { throw "超过等待时限；渲染进程中的脚本可能仍在运行，须先恢复测试库窗口后再驱动" }
    $payload = $Output.Trim().TrimStart([char]0xfeff)
    $lines = @($payload -split '\r?\n')
    $warningCount = 0
    while ($warningCount -lt $lines.Count -and $lines[$warningCount] -match '^(?:\[warn\]\s|Received CLI command \[.*\]$)') { $warningCount++ }
    if ($warningCount -gt 0) {
      if ($warningCount -ge $lines.Count -or $lines[$warningCount] -notmatch '^=>\s*') { throw '返回值不是有效 JSON' }
      $payload = $lines[$warningCount..($lines.Count - 1)] -join "`n"
    }
    $json = ($payload -replace '^=>\s*', '').Trim()
    if (-not $json) { throw '没有返回结果' }
    try { $value = ConvertFrom-Json -InputObject $json -ErrorAction Stop } catch { throw '返回值不是有效 JSON' }
    if ($null -eq $value -or $value -isnot [System.Management.Automation.PSCustomObject]) { throw '返回值必须是 JSON 对象' }
    if ($value.error) { throw "脚本错误：$($value.error)" }
    if (@($value.errors | Where-Object { $_ }).Count -gt 0) { throw "脚本错误：$($value.errors -join '；')" }
    if ($value.failed) { throw "断言失败：$($value.failed | ConvertTo-Json -Compress -Depth 6)" }
    foreach ($name in @('ok', 'success')) {
      $property = $value.PSObject.Properties[$name]
      if ($property -and $property.Value -is [bool] -and -not $property.Value) { throw "$name=false" }
    }
    if ($value.status -in @('failed', 'error', 'timeout', 'timed-out')) { throw "status=$($value.status)" }
    foreach ($check in (@($value.checks) + @($value.assertions))) {
      if (-not $check) { continue }
      foreach ($name in @('pass', 'passed', 'ok')) {
        $property = $check.PSObject.Properties[$name]
        if ($property -and $property.Value -is [bool] -and -not $property.Value) { throw "检查未通过：$($check | ConvertTo-Json -Compress -Depth 6)" }
      }
    }
    return $value
  } catch {
    $exception = New-Object System.InvalidOperationException("[$Label] $($_.Exception.Message)")
    $exception.Data['QaOutput'] = $Output
    $exception.Data['QaLabel'] = $Label
    throw $exception
  }
}

function Invoke-QaEval {
  param(
    [Parameter(Mandatory=$true)][string]$Code,
    [string]$Label = 'eval',
    [Parameter(Mandatory=$true)][string]$VaultName,
    [Parameter(Mandatory=$true)][string]$VaultPath,
    [int]$TimeoutSec = 180,
    [string]$ObsidianCli
  )
  $expected = Assert-QaVaultPath -VaultPath $VaultPath
  $guardedCode = '(()=>{const expected=' + ($expected | ConvertTo-Json -Compress) + ';const actual=app.vault.adapter.basePath.replaceAll("\\","/").replace(/\/+$/,"");if(actual.toLowerCase()!==expected.toLowerCase())throw Error("Refusing non-QA vault");return eval(' + ($Code | ConvertTo-Json -Compress) + ');})()'
  $invoke = Join-Path $PSScriptRoot 'Invoke-QaObsidian.ps1'
  $job = Start-Job -ScriptBlock {
    param($invokePath, $name, $path, $evalCode, $cli)
    & $invokePath -Command eval -VaultName $name -VaultPath $path -Arguments "code=$evalCode" -ObsidianCli $cli
  } -ArgumentList $invoke, $VaultName, $VaultPath, $guardedCode, $ObsidianCli
  try {
    $finished = Wait-Job $job -Timeout $TimeoutSec
    if (-not $finished) { Stop-Job $job -ErrorAction SilentlyContinue }
    $jobErrors = @()
    $output = (Receive-Job $job -ErrorAction SilentlyContinue -ErrorVariable jobErrors | Out-String)
    if ($finished -and ($job.State -ne 'Completed' -or $jobErrors.Count -gt 0)) {
      $exception = New-Object System.InvalidOperationException("[$Label] CLI 作业失败：$($jobErrors -join '；')")
      $exception.Data['QaOutput'] = $output
      $exception.Data['QaLabel'] = $Label
      throw $exception
    }
    $value = ConvertFrom-QaEvalOutput -Output $output -Label $Label -TimedOut:(-not $finished)
    return [pscustomobject]@{ Output = $output; Value = $value }
  } finally {
    Remove-Job $job -Force -ErrorAction SilentlyContinue
  }
}

function Get-QaAcceptanceState {
  param([Parameter(Mandatory=$true)][string]$BuildDirectory, [Parameter(Mandatory=$true)][string]$VaultPath)
  $match = Test-QaArtifactMatch -BuildDirectory $BuildDirectory -VaultPath $VaultPath
  if (-not $match.Ok) { throw $match.Message }
  $commit = (& git -C $BuildDirectory rev-parse HEAD | Out-String).Trim()
  if ($LASTEXITCODE) { throw '无法读取验收提交。' }
  $sourceHash = Assert-QaBuiltSource -BuildDirectory $BuildDirectory
  $fingerprint = Join-Path $VaultPath '.qa-build.json'
  if (-not (Test-Path -LiteralPath $fingerprint -PathType Leaf)) { throw '缺少已部署构建指纹。' }
  $deployment = Get-Content -Raw -LiteralPath $fingerprint | ConvertFrom-Json
  if ($deployment.sourceHash -cne $sourceHash) { throw '部署源码摘要不符，请重新构建并部署。' }
  return [pscustomobject][ordered]@{ commit = $commit; sourceHash = $sourceHash; artifacts = $match.Hashes; deploymentHash = (Get-FileHash -LiteralPath $fingerprint -Algorithm SHA256).Hash }
}

function Assert-QaAcceptanceUnchanged {
  param([Parameter(Mandatory=$true)]$Before, [Parameter(Mandatory=$true)]$After)
  foreach ($name in @('commit','sourceHash','artifacts','deploymentHash')) {
    if (($Before.$name | ConvertTo-Json -Depth 5 -Compress) -cne ($After.$name | ConvertTo-Json -Depth 5 -Compress)) {
      throw "验收期间 $name 已变化。当前证据失效，请固定构建后重新部署并验收。"
    }
  }
}

function Get-QaSourceHash {
  param([Parameter(Mandatory=$true)][string]$BuildDirectory)
  $hash = (& node (Join-Path $PSScriptRoot '../scripts/source-files.mjs') --hash $BuildDirectory | Out-String).Trim()
  if ($LASTEXITCODE -or $hash -notmatch '^[a-f0-9]{64}$') { throw '无法计算验收源码摘要。' }
  return $hash
}

function Assert-QaBuiltSource {
  param([Parameter(Mandatory=$true)][string]$BuildDirectory)
  $infoPath = Join-Path $BuildDirectory 'build-info.json'
  if (-not (Test-Path -LiteralPath $infoPath -PathType Leaf)) { throw '缺少 build-info.json，请先运行 npm run build。' }
  $info = Get-Content -Raw -LiteralPath $infoPath | ConvertFrom-Json
  $hash = Get-QaSourceHash -BuildDirectory $BuildDirectory
  if ($info.sourceHash -cne $hash) { throw '构建后源码已变化，请固定源码后重新构建。' }
  foreach ($name in @('main.js','manifest.json','styles.css')) {
    $file = Join-Path $BuildDirectory $name
    if (-not (Test-Path -LiteralPath $file -PathType Leaf) -or $info.artifacts.$name -ne (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash) {
      throw "构建产物与 build-info.json 不一致：$name"
    }
  }
  return $hash
}
