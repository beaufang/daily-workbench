function Get-QaSuitePlan {
  param(
    [Parameter(Mandatory=$true)]$Manifest,
    [string]$Profile = 'full',
    [string[]]$Scripts = @()
  )
  $entries = @($Manifest.scripts)
  $byName = @{}
  foreach ($entry in $entries) {
    if ($byName.ContainsKey($entry.file)) { throw "Duplicate QA script: $($entry.file)" }
    $byName[$entry.file] = $entry
  }
  $selected = if ($Scripts.Count) { @($Scripts) } elseif ($Profile -eq 'full') {
    @($entries | Where-Object kind -eq 'journey' | ForEach-Object file)
  } elseif ($Profile -eq 'visual') {
    @($entries | Where-Object { $_.kind -eq 'capture' -and $_.features -contains 'visual' } | ForEach-Object file)
  } else {
    @($entries | Where-Object { $_.kind -eq 'journey' -and $_.features -contains $Profile } | ForEach-Object file)
  }
  if (-not $selected.Count) { throw "No journeys selected for profile: $Profile" }
  $visiting = @{}
  $done = @{}
  $plan = [System.Collections.Generic.List[object]]::new()
  function Add-QaDependency([string]$Name) {
    if (-not $byName.ContainsKey($Name)) { throw "Unknown QA script: $Name" }
    $entry = $byName[$Name]
    if ($entry.kind -notin @('journey','capture')) { throw "Script is not a maintained journey: $Name ($($entry.kind))" }
    if ($visiting[$Name]) { throw "QA dependency cycle: $Name" }
    if ($done[$Name]) { return }
    $visiting[$Name] = $true
    foreach ($dependency in $entry.requires) { Add-QaDependency $dependency }
    $visiting[$Name] = $false
    $done[$Name] = $true
    $plan.Add($entry)
  }
  foreach ($name in $selected) { Add-QaDependency $name }
  return $plan.ToArray()
}

function Assert-QaJourneyResult {
  param([Parameter(Mandatory=$true)]$Entry, [Parameter(Mandatory=$true)]$Result)
  if ($Entry.kind -eq 'journey') {
    $count = $Result.passed
    if ($count -is [bool]) {
      if (!$count) { throw "$($Entry.file): journey failed" }
      $count = @($Result.results).Count
    }
    if ($null -eq $count -or $null -eq $Result.results -or $count -lt $Entry.minimumAssertions) {
      throw "$($Entry.file): assertion count below $($Entry.minimumAssertions)"
    }
    if ($count -ne @($Result.results).Count) { throw "$($Entry.file): assertion count does not match evidence" }
  }
  if ($Result.access -and ($Result.access.blocked -ne 0 -or $Result.access.broadEnumeration -ne 0)) {
    throw "$($Entry.file): prohibited source access detected"
  }
}

function Assert-QaAccessResult {
  param([Parameter(Mandatory=$true)]$Result)
  if ($null -eq $Result.blocked -or $null -eq $Result.broadEnumeration) { throw 'Missing source-access instrumentation evidence' }
  if ($Result.blocked -ne 0 -or $Result.broadEnumeration -ne 0) { throw 'Prohibited source access detected' }
}

function Get-QaSuiteOutcome {
  param([Parameter(Mandatory=$true)]$Results)
  if (@($Results | Where-Object status -ne 'passed').Count) { return 'failed' }
  if (@($Results | ForEach-Object skipped | Where-Object { $null -ne $_ }).Count) { return 'passed_with_skips' }
  return 'passed'
}
