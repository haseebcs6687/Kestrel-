param(
    [string]$ComposeFile = "compose.yaml",
    [string]$Service = "postgres",
    [string]$OutputDir = (Join-Path $env:LOCALAPPDATA "kestrel\backups"),
    [string]$Database = ""
)

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path.TrimEnd("\")
$resolvedOutParent = [System.IO.Path]::GetFullPath($OutputDir)
if ($resolvedOutParent.Equals($repoRoot, [System.StringComparison]::OrdinalIgnoreCase) -or
    $resolvedOutParent.StartsWith("$repoRoot\", [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to write PostgreSQL backups inside the git repository: $resolvedOutParent"
}

if (-not [string]::IsNullOrWhiteSpace($Database) -and ($Database -notmatch "^[A-Za-z0-9_-]+$")) {
    throw "Invalid database identifier: $Database"
}

New-Item -ItemType Directory -Force -Path $resolvedOutParent | Out-Null

$timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$dbLabel = if ([string]::IsNullOrWhiteSpace($Database)) { "default" } else { $Database }
$dumpPath = Join-Path $resolvedOutParent "kestrel_${dbLabel}_${timestamp}.dump"
$tmpPath = "$dumpPath.tmp"

# Use cmd.exe redirection so Windows PowerShell 5.1 does not re-encode binary pg_dump bytes as UTF-16 text.
if ([string]::IsNullOrWhiteSpace($Database)) {
    $cmdLine = "docker compose -f `"$ComposeFile`" exec -T $Service sh -c `"pg_dump -U \`"`$POSTGRES_USER\`" -d \`"`$POSTGRES_DB\`" --format=custom --no-owner --no-privileges`" > `"$tmpPath`""
} else {
    $cmdLine = "docker compose -f `"$ComposeFile`" exec -T -e KESTREL_DUMP_DB=`"$Database`" $Service sh -c `"pg_dump -U \`"`$POSTGRES_USER\`" -d \`"`$KESTREL_DUMP_DB\`" --format=custom --no-owner --no-privileges`" > `"$tmpPath`""
}

try {
    & cmd.exe /c $cmdLine
    if ($LASTEXITCODE -ne 0) {
        throw "pg_dump failed with exit code $LASTEXITCODE"
    }
    $info = Get-Item $tmpPath
    if ($info.Length -le 0) {
        throw "Backup file is empty: $tmpPath"
    }
    Move-Item -Force -Path $tmpPath -Destination $dumpPath
    $finalInfo = Get-Item $dumpPath
    Write-Output "Backup written: $($finalInfo.FullName) ($($finalInfo.Length) bytes)"
} catch {
    Remove-Item -Force -Path $tmpPath -ErrorAction SilentlyContinue
    throw
}
