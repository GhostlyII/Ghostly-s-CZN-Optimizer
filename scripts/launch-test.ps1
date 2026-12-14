param([switch]$ResolveOnly, [string]$ReleasesPath)
$ErrorActionPreference = 'Stop'
function Assert-ChildPath([string]$Root, [string]$Target) {
    $base = [IO.Path]::GetFullPath($Root).TrimEnd('\')
    $full = [IO.Path]::GetFullPath($Target)
    if (-not $full.StartsWith($base + '\', [StringComparison]::OrdinalIgnoreCase)) { throw "Path is outside its intended directory: $full" }
    $current = $full
    while ($current.Length -ge $base.Length) {
        if (Test-Path -LiteralPath $current) {
            $item = Get-Item -LiteralPath $current -Force
            if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "Linked paths are protected: $current" }
        }
        if ($current -eq $base) { break }
        $current = [IO.Path]::GetDirectoryName($current)
    }
    return $full
}
try {
    if (-not $ReleasesPath) { $ReleasesPath = Join-Path (Split-Path $PSScriptRoot -Parent) 'release-tauri' }
    $ReleasesPath = [IO.Path]::GetFullPath($ReleasesPath)
    $recordPath = Assert-ChildPath $ReleasesPath (Join-Path $ReleasesPath 'latest-build.json')
    if (-not (Test-Path -LiteralPath $recordPath -PathType Leaf)) { throw 'No successful-build record. Run Build App.bat first.' }
    $record = Get-Content -LiteralPath $recordPath -Raw | ConvertFrom-Json
    $entry = $record.latest
    if ($record.schemaVersion -ne 1 -or $entry.version -notmatch '^\d+\.\d+\.\d+(-beta\.\d{10})?$' -or $entry.channel -notin @('test','release')) { throw 'Invalid successful-build record.' }
    $relative = "$($entry.version)/Ghostlys-CZN-Optimizer-$($entry.version).exe"
    if ($entry.file -cne $relative -or $entry.sha256 -notmatch '^[A-F0-9]{64}$' -or $entry.bytes -le 0) { throw 'Invalid artifact metadata.' }
    $artifact = Assert-ChildPath $ReleasesPath (Join-Path $ReleasesPath $relative)
    if (-not (Test-Path -LiteralPath $artifact -PathType Leaf)) { throw 'Recorded build is missing. Run Build App.bat again.' }
    if ((Get-Item -LiteralPath $artifact).Length -ne $entry.bytes -or (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash -cne $entry.sha256) { throw 'Recorded build checksum does not match. Run Build App.bat again.' }
    if ($ResolveOnly) { Write-Output $artifact; exit 0 }
    $running = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like 'Ghostlys-CZN-Optimizer*' -or $_.ProcessName -eq 'ghostly-czn-optimizer' })
    if ($running.Count) { throw 'A copy of the app is still running. Close it, then launch the test build again.' }
    $documents = Join-Path $env:USERPROFILE 'Documents'
    $testFolder = Assert-ChildPath $documents (Join-Path $documents 'Ghostlys CZN Optimizer (Test)')
    $realData = Assert-ChildPath $documents (Join-Path $documents 'Ghostlys CZN Optimizer/CZN-Optimizer-Data')
    $testData = Assert-ChildPath $testFolder (Join-Path $testFolder 'CZN-Optimizer-Data')
    New-Item -ItemType Directory -Path $testFolder -Force | Out-Null
    if (-not (Test-Path -LiteralPath $testData) -and (Test-Path -LiteralPath $realData)) {
        Write-Host 'First test run: copying existing data as the starting test data...'
        Copy-Item -LiteralPath $realData -Destination $testData -Recurse
    }
    # Verify a staged copy before replacing any previous test executable.
    $destination = Assert-ChildPath $testFolder (Join-Path $testFolder ([IO.Path]::GetFileName($artifact)))
    $stage = Assert-ChildPath $testFolder (Join-Path $testFolder ('.optimizer-stage-' + [Guid]::NewGuid().ToString('N') + '.tmp'))
    try {
        Copy-Item -LiteralPath $artifact -Destination $stage
        if ((Get-FileHash -LiteralPath $stage -Algorithm SHA256).Hash -cne $entry.sha256) { throw 'Test copy checksum does not match.' }
        # Only known top-level executable filenames are replaceable. No profile or directory deletion.
        $oldFiles = @(Get-ChildItem -LiteralPath $testFolder -File | Where-Object { $_.Name -match '^Ghostlys-CZN-Optimizer-\d+\.\d+\.\d+(-beta\.\d{10})?\.exe$' })
        foreach ($file in $oldFiles) { $null = Assert-ChildPath $testFolder $file.FullName }
        foreach ($file in $oldFiles) { Remove-Item -LiteralPath $file.FullName }
        $null = Assert-ChildPath $testFolder $stage
        $null = Assert-ChildPath $testFolder $destination
        Move-Item -LiteralPath $stage -Destination $destination
    } finally {
        if (Test-Path -LiteralPath $stage) { $null = Assert-ChildPath $testFolder $stage; Remove-Item -LiteralPath $stage }
    }
    Write-Host "Starting $([IO.Path]::GetFileName($destination)) with separate Test data..."
    # An interactive app is intentionally visible when the owner runs the launcher.
    Start-Process -FilePath $destination
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
