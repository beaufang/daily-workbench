param(
  [string]$File,
  [switch]$Execute,
  [switch]$NoBackup
)
$ErrorActionPreference = 'Stop'

if (-not $File) {
  if (-not $env:APPDATA) { throw '拿不到 %APPDATA%，请用 -File 指定 obsidian.json 路径。' }
  $File = Join-Path $env:APPDATA 'obsidian\obsidian.json'
}
if (-not (Test-Path -LiteralPath $File)) { throw "配置文件不存在：$File" }

$raw = [System.IO.File]::ReadAllText($File)
$json = $raw | ConvertFrom-Json
if (-not $json.vaults) { throw "$File 里没有 vaults 字段，不像 Obsidian 的全局配置，停止。" }

$entries = @($json.vaults.PSObject.Properties)
$stale = @($entries | Where-Object { -not (Test-Path -LiteralPath $_.Value.path) })
$alive = @($entries | Where-Object { Test-Path -LiteralPath $_.Value.path })

Write-Host ''
Write-Host "Obsidian 库列表：$File" -ForegroundColor Cyan
Write-Host ("  共 {0} 条：存活 {1}，目录已不存在 {2}" -f $entries.Count, $alive.Count, $stale.Count)
foreach ($entry in $stale) {
  $openText = if ($entry.Value.open) { '（看似仍开着窗口）' } else { '' }
  Write-Host ("  [待清] {0}  {1} {2}" -f $entry.Name, $entry.Value.path, $openText) -ForegroundColor Yellow
}
if ($stale.Count -eq 0) {
  Write-Host '  [OK] 没有指向空目录的条目。' -ForegroundColor Green
  Write-Host ''
  Write-Host '提示：如果 Obsidian 仍在库列表里显示某个已删的库，那是它运行中的内存副本；重启后它会读这份文件。'
  return
}

if (-not $Execute) {
  Write-Host ''
  Write-Host '这是演练（默认）。确认后加 -Execute 真删（会先自动备份）。' -ForegroundColor Cyan
  return
}

$staleIds = @($stale | ForEach-Object { $_.Name })
$aliveIds = @($alive | ForEach-Object { $_.Name } | Sort-Object)
$backupPath = $null
if (-not $NoBackup) {
  $backupPath = Join-Path $env:TEMP ("obsidian-json-bak-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.json')
  Copy-Item -LiteralPath $File -Destination $backupPath -Force
}

$filtered = [ordered]@{}
foreach ($entry in $entries) {
  if ($staleIds -contains $entry.Name) { continue }
  $filtered[$entry.Name] = $entry.Value
}
$newVaults = [ordered]@{}
foreach ($key in $filtered.Keys) { $newVaults[$key] = $filtered[$key] }
$newRoot = [ordered]@{}
foreach ($prop in $json.PSObject.Properties) {
  $newRoot[$prop.Name] = if ($prop.Name -eq 'vaults') { $newVaults } else { $prop.Value }
}
$updated = $newRoot | ConvertTo-Json -Depth 10 -Compress

try {
  $check = $updated | ConvertFrom-Json
  $checkIds = @($check.vaults.PSObject.Properties | ForEach-Object { $_.Name } | Sort-Object)
  if ($checkIds.Count -ne $aliveIds.Count -or (Compare-Object $checkIds $aliveIds)) {
    throw "校验失败：存活条目集合变了（$($checkIds.Count) vs $($aliveIds.Count)）"
  }
} catch {
  if ($backupPath) { Copy-Item -LiteralPath $backupPath -Destination $File -Force }
  throw "重建后的 JSON 未通过校验，已回滚：$($_.Exception.Message)"
}

[System.IO.File]::WriteAllText($File, $updated, (New-Object System.Text.UTF8Encoding($false)))
Write-Host ''
Write-Host ("[OK] 已清理 {0} 条，剩 {1} 条" -f $staleIds.Count, $aliveIds.Count) -ForegroundColor Green
if ($backupPath) { Write-Host "  备份：$backupPath" }
Write-Host '  注意：Obsidian 若在运行，它的内存副本仍记得被删的库；重启后读这份文件即干净。'
