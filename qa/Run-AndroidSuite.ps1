#requires -Version 7.3
param(
 [ValidateSet('smoke','share','navigation','batchadd','full')][string]$Profile='smoke',
 [ValidateRange(5554,5682)][int]$Port=5680,
 [ValidateRange(60,900)][int]$BootTimeoutSec=360,
 [string]$EvidenceRoot,
 [switch]$Diagnostic
)
$ErrorActionPreference='Stop'
. "$PSScriptRoot/session-lib.ps1"
. "$PSScriptRoot/track-lib.ps1"
. "$PSScriptRoot/android/emulator.ps1"
if(!$EvidenceRoot){$EvidenceRoot=Get-EvidenceRootDefault}
$root=Assert-QaVaultPath -VaultPath $EvidenceRoot
$cache=Assert-QaVaultPath -VaultPath (Join-Path $env:LOCALAPPDATA 'daily-workbench/android')
$id=[guid]::NewGuid().ToString('n').Substring(0,12)
$output="$root/android-$(Get-Date -Format yyyyMMdd-HHmmss)-$id"
New-Item -ItemType Directory -Path $output | Out-Null
New-Item -ItemType Directory -Force -Path $cache | Out-Null
$Profile=$Profile.ToLowerInvariant()
$report=[ordered]@{status='failed';profile=$Profile;started=(Get-Date).ToString('o');diagnostic=[bool]$Diagnostic;releaseReady=$false;output=$output}
$session=@{name="wbqa_$id";port=$Port;output=$output;timeout=$BootTimeoutSec}
$previous=$env:ANDROID_AVD_HOME
$lease=$null
Write-Host "[android] $output"
Push-Location (Split-Path -Parent $PSScriptRoot)
try{
 foreach($tool in 'node','adb','avdmanager','emulator.exe','java'){Get-Command $tool -ErrorAction Stop | Out-Null}
 if([int](node -p 'process.versions.node.split(".")[0]') -lt 24){throw 'Android QA requires Node.js 24+'}
 $report.commit=git rev-parse HEAD
 if(!$report.commit -or (!$Diagnostic -and (git status --porcelain))){throw 'Use a clean commit or -Diagnostic'}
 $report.sourceHash=Assert-QaBuiltSource -BuildDirectory $PWD.Path
 $report.artifacts=(Get-Content -Raw build-info.json | ConvertFrom-Json).artifacts
 $lease=Enter-QaLease -VaultPath $cache -OwnerLabel 'android' -Track $session.name
 $apk=Get-AndroidQaApk $cache
 $report.apk=(Get-FileHash -LiteralPath $apk).Hash
 $env:ANDROID_AVD_HOME="$output/avd"
 New-Item -ItemType Directory -Path $env:ANDROID_AVD_HOME | Out-Null
 Write-Host "[android] boot $($session.name) on emulator-$Port"
 Start-AndroidQaEmulator $session
 $report.booted=(Get-Date).ToString('o')
 node qa/android/run.mjs "emulator-$Port" $session.name $output $Profile $apk
 if($LASTEXITCODE){throw "Android journey failed ($LASTEXITCODE)"}
 $result=Get-Content -Raw "$output/journeys.json" | ConvertFrom-Json
 if(!$result.passed -or !$result.assertions -or $result.errors.Count){throw 'Invalid journey result'}
 if((git rev-parse HEAD) -ne $report.commit -or (Assert-QaBuiltSource -BuildDirectory $PWD.Path) -ne $report.sourceHash -or (!$Diagnostic -and (git status --porcelain))){throw 'Checkout or build changed during QA'}
 $now=(Get-Content -Raw build-info.json | ConvertFrom-Json).artifacts
 foreach($file in 'main.js','styles.css','manifest.json'){if($report.artifacts.$file -ne $now.$file){throw "Changed artifact: $file"}}
 $report.status='passed'
}catch{
 $report.error=$_.Exception.Message
}finally{
 try{Stop-AndroidQaEmulator $session}catch{$report.status='failed';$report.cleanupError=$_.Exception.Message}
 $env:ANDROID_AVD_HOME=$previous
 Exit-QaLease $lease
 if(Test-Path -LiteralPath "$output/journeys.json"){$report.journeys=Get-Content -Raw "$output/journeys.json" | ConvertFrom-Json}
 $report.finished=(Get-Date).ToString('o')
 $report.releaseReady=$report.status -eq 'passed' -and !$Diagnostic -and $Profile -eq 'full'
 $report | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath "$output/suite.json" -Encoding utf8
 Pop-Location
}
if($report.status -ne 'passed'){throw "$($report.error) $($report.cleanupError) See $output/suite.json"}
Write-Host "[android] passed: $($report.journeys.assertions) assertions, $output/suite.json"
