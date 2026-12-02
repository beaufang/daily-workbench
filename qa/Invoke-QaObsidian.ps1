#requires -Version 7.3
param(
  [Parameter(Mandatory=$true)][string]$Command,
  [Parameter(Mandatory=$true)][string]$VaultName,
  [Parameter(Mandatory=$true)][string]$VaultPath,
  [string[]]$Arguments = @(),
  [string]$ObsidianCli
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandArgumentPassing = 'Standard'
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
. (Join-Path $PSScriptRoot 'session-lib.ps1')
$qaExpectedPath = Assert-QaVaultPath -VaultPath $VaultPath
$qaTrackLib = Join-Path $PSScriptRoot 'track-lib.ps1'
if (Test-Path -LiteralPath $qaTrackLib) {
  . $qaTrackLib
  $ObsidianCli = Get-ObsidianCli -ObsidianCli $ObsidianCli
} elseif (-not $ObsidianCli) {
  $ObsidianCli = if ($env:OBSIDIAN_CLI) { $env:OBSIDIAN_CLI } else { 'C:\Program Files\Obsidian\Obsidian.com' }
}
if (-not (Test-Path -LiteralPath $ObsidianCli)) { throw "找不到 Obsidian CLI：$ObsidianCli（用 -ObsidianCli 或环境变量 OBSIDIAN_CLI 指定）" }
if (-not $global:QaVerifiedVaultPaths) { $global:QaVerifiedVaultPaths = @{} }
if (-not $global:QaVerifiedVaultPaths[$qaExpectedPath]) {
  $qaPathOutput = (& $ObsidianCli "vault=$VaultName" 'vault' 'info=path' | Out-String).Trim()
  if ($LASTEXITCODE -ne 0) { throw 'Obsidian CLI 无法解析测试库路径。' }
  try { $qaResolvedPath = Resolve-QaFullPath -Path $qaPathOutput } catch { $qaResolvedPath = '' }
  if ($qaResolvedPath -ne $qaExpectedPath) {
    throw "Synthetic QA vault is unavailable. No operation executed. CLI response: $qaPathOutput"
  }
  $global:QaVerifiedVaultPaths[$qaExpectedPath] = $true
}
& $ObsidianCli "vault=$VaultName" $Command @Arguments
if ($LASTEXITCODE -ne 0) { throw "Obsidian CLI 命令失败：$Command（退出码 $LASTEXITCODE）" }
