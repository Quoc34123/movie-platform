param([string[]]$ComposeArguments = @())

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $repoRoot
try {
    # UTF-8 input is ASCII-compatible; no credentials leave the container.
    Get-Content -LiteralPath 'infrastructure/docker/catalog-samples.sql' -Raw |
        & docker compose @ComposeArguments exec -T postgres sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    if ($LASTEXITCODE -ne 0) { throw 'Catalog seed failed. The transaction was rolled back.' }
    Write-Host 'Catalog samples ready: 24 fictional movies, 9 genres, 4 collections. No video files attached.'
} finally { Pop-Location }
