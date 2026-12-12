param(
  [Parameter(Mandatory=$true)][string]$VaultName,
  [Parameter(Mandatory=$true)][string]$VaultPath,
  [Parameter(Mandatory=$true)][string]$BuildDirectory,
  [string]$Track,
  [int]$LeaseTtlMinutes = 30,
  [switch]$NoLease,
  [switch]$Force
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'session-lib.ps1')
$VaultPath = Assert-QaVaultPath -VaultPath $VaultPath
$qaTrackLib = Join-Path $PSScriptRoot 'track-lib.ps1'
$qaHasTrackLib = Test-Path -LiteralPath $qaTrackLib
if ($qaHasTrackLib) { . $qaTrackLib }

$null = & (Join-Path $PSScriptRoot 'Invoke-QaObsidian.ps1') -Command 'version' -VaultName $VaultName -VaultPath $VaultPath
$qaPluginDir = Join-Path $VaultPath '.obsidian/plugins/daily-workbench'
$qaSourcePath = [System.IO.Path]::GetFullPath($BuildDirectory).Replace('\', '/').TrimEnd('/')

$qaLease = $null
if (-not $NoLease) {
  $qaLease = Enter-QaLease -VaultPath $VaultPath -OwnerLabel 'Deploy-Plugin.ps1' -Track $Track -LeaseTtlMinutes $LeaseTtlMinutes -Force:$Force
}

try {
  foreach ($qaFile in @('main.js','manifest.json','styles.css')) {
    $qaSource = Join-Path $BuildDirectory $qaFile
    if (-not (Test-Path -LiteralPath $qaSource)) { throw "Build artifact missing: $qaSource（先在该工作树里 npm run build）" }
  }
  $qaSourceHash = Assert-QaBuiltSource -BuildDirectory $BuildDirectory
  New-Item -ItemType Directory -Force -Path $qaPluginDir | Out-Null
  foreach ($qaFile in @('main.js','manifest.json','styles.css')) {
    Copy-Item -LiteralPath (Join-Path $BuildDirectory $qaFile) -Destination (Join-Path $qaPluginDir $qaFile) -Force
  }
  $qaArtifactState = Test-QaArtifactMatch -BuildDirectory $BuildDirectory -VaultPath $VaultPath
  if (-not $qaArtifactState.Ok) { throw $qaArtifactState.Message }

  $qaVersion = (Get-Content -Raw -LiteralPath (Join-Path $BuildDirectory 'manifest.json') | ConvertFrom-Json).version

  $qaReloadCode = '(async()=>{const p=app.plugins;if(p.enabledPlugins.has(''obsidian-home''))await p.disablePluginAndSave(''obsidian-home'');await p.loadManifests();const disk=JSON.parse(await app.vault.adapter.read(''.obsidian/plugins/daily-workbench/manifest.json''));const cur=p.manifests[''daily-workbench''];if(cur){Object.assign(cur,disk);}else{p.manifests[''daily-workbench'']={...disk,dir:''.obsidian/plugins/daily-workbench''};}if(!p.enabledPlugins.has(''daily-workbench'')){await p.enablePluginAndSave(''daily-workbench'');}else{await p.disablePlugin(''daily-workbench'');await p.enablePlugin(''daily-workbench'');}for(const leaf of app.workspace.getLeavesOfType(''daily-workbench'')){await leaf.loadIfDeferred();if(typeof leaf.view.render!==''function'')throw Error(''QA home view is not ready'');}const q=p.plugins[''daily-workbench''];return {enabled:!!q,version:q?.manifest?.version,command:!!app.commands.commands[''daily-workbench:open-home'']};})()'
  $qaState = Invoke-QaEval -Code $qaReloadCode -Label 'deploy-reload' -VaultName $VaultName -VaultPath $VaultPath
  if (-not $qaState.Value.enabled -or -not $qaState.Value.command -or $qaState.Value.version -ne $qaVersion) {
    throw "部署重载未就绪：$($qaState.Output)"
  }
  if ($qaHasTrackLib) {
    $qaSha = $qaArtifactState.Hashes['main.js']
    $qaBranch = (& git -C $qaSourcePath rev-parse --abbrev-ref HEAD 2>$null | Out-String).Trim()
    $qaCommit = (& git -C $qaSourcePath rev-parse HEAD 2>$null | Out-String).Trim()
    @{
      sourceHash = $qaSourceHash; sha256 = $qaSha; artifacts = $qaArtifactState.Hashes; version = $qaVersion; branch = $qaBranch; commit = $qaCommit
      pluginDir = $qaSourcePath; track = $Track; vault = $VaultName; at = (Get-Date).ToUniversalTime().ToString('o')
    } | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $VaultPath '.qa-build.json') -Encoding utf8
    Write-Host "[deploy] $VaultName <- $qaVersion / $qaBranch @ $(Format-ShortHash $qaCommit) sha=$(Format-ShortHash $qaSha 12)"
  }
  $qaState.Output
} finally {
  Exit-QaLease -Lease $qaLease
}
