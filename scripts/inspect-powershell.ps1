#requires -Version 7.3
$ErrorActionPreference = 'Stop'
$files = @([Console]::In.ReadToEnd() | ConvertFrom-Json)
$result = foreach ($file in $files) {
  $text = [System.IO.File]::ReadAllText($file)
  $tokens = $null
  $errors = $null
  $null = [System.Management.Automation.Language.Parser]::ParseInput($text, [ref]$tokens, [ref]$errors)
  if ($errors.Count) { throw "$file`: $($errors[0].Message)" }
  $ranges = @($tokens | Where-Object Kind -eq Comment | ForEach-Object {
    [ordered]@{ start = $_.Extent.StartOffset; end = $_.Extent.EndOffset }
  })
  [ordered]@{ file = $file; ranges = $ranges }
}
ConvertTo-Json -InputObject @($result) -Depth 5 -Compress
