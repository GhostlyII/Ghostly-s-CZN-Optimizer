param(
  [Parameter(Mandatory = $true)][string[]]$Patterns,
  [Parameter(Mandatory = $true)][string]$OutDir
)
# Finds the latest 200-status Wayback snapshot for every URL matching the given CDX patterns
# and downloads the original (id_) bytes into OutDir. Writes an index.csv of what was fetched.
$ErrorActionPreference = 'Stop'
$ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'
New-Item -ItemType Directory -Force $OutDir | Out-Null
$latest = @{}
foreach ($p in $Patterns) {
  $url = "https://web.archive.org/cdx/search/cdx?url=$p&output=txt&fl=timestamp,original,urlkey&filter=statuscode:200&limit=20000"
  $resp = Invoke-WebRequest -UseBasicParsing -UserAgent $ua -Uri $url -TimeoutSec 120
  foreach ($line in ($resp.Content -split "`n")) {
    $parts = $line.Trim() -split ' '
    if ($parts.Count -lt 3) { continue }
    $ts = $parts[0]; $orig = $parts[1]; $key = $parts[2]
    if ($key -match '\?') { continue }            # skip query-string variants
    if (-not $latest.ContainsKey($key) -or $latest[$key].ts -lt $ts) { $latest[$key] = @{ ts = $ts; orig = $orig } }
  }
}
$rows = @()
foreach ($k in ($latest.Keys | Sort-Object)) {
  $e = $latest[$k]
  $name = ($e.orig -replace '^https?://(www\.)?prydwen\.gg/', '' -replace '[^A-Za-z0-9._-]', '_').Trim('_')
  if (-not $name) { $name = 'root' }
  $dest = Join-Path $OutDir $name
  $status = 'not attempted'
  for ($attempt = 1; $attempt -le 4; $attempt++) {
    try {
      Invoke-WebRequest -UseBasicParsing -UserAgent $ua -Uri ("https://web.archive.org/web/{0}id_/{1}" -f $e.ts, $e.orig) -OutFile $dest -TimeoutSec 120
      $status = 'ok'; break
    } catch {
      $status = $_.Exception.Message
      Start-Sleep -Seconds (3 * $attempt)
    }
  }
  $bytes = 0; if (Test-Path $dest) { $bytes = (Get-Item $dest).Length }
  $rows += [pscustomobject]@{ file = $name; timestamp = $e.ts; url = $e.orig; bytes = $bytes; status = $status }
  Start-Sleep -Milliseconds 1200
}
$rows | Export-Csv -NoTypeInformation -Path (Join-Path $OutDir 'index.csv')
$rows | Format-Table -AutoSize | Out-String -Width 300
