param([Parameter(Mandatory = $true)][string]$Dir)
# Decompresses any file in Dir whose first two bytes are the gzip magic number (1f 8b), in place.
Get-ChildItem -File $Dir | ForEach-Object {
  $bytes = [IO.File]::ReadAllBytes($_.FullName)
  if ($bytes.Length -gt 2 -and $bytes[0] -eq 0x1f -and $bytes[1] -eq 0x8b) {
    $in = New-Object IO.MemoryStream(, $bytes)
    $gz = New-Object IO.Compression.GZipStream($in, [IO.Compression.CompressionMode]::Decompress)
    $out = New-Object IO.MemoryStream
    $gz.CopyTo($out); $gz.Dispose()
    [IO.File]::WriteAllBytes($_.FullName, $out.ToArray())
    "gunzipped: $($_.Name) $($bytes.Length) -> $($out.Length)"
  }
}
