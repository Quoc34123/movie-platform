param(
    [string[]]$ComposeArguments = @(),
    [string]$CacheDirectory = '.artifacts/legal-samples',
    [string]$OutputDirectory = '.artifacts/legal-sample-seed'
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $repoRoot
try {
    # Storage validation happens first; a bad source, policy or credential never enqueues a job.
    $result = & (Join-Path $PSScriptRoot 'Seed-LegalSamples.ps1') -ComposeArguments $ComposeArguments `
        -CacheDirectory $CacheDirectory -OutputDirectory $OutputDirectory
    & (Join-Path $PSScriptRoot 'Initialize-MediaStorage.ps1') -ComposeArguments $ComposeArguments | Write-Host
    $ErrorActionPreference = 'Continue'
    & docker compose @ComposeArguments --profile tools run --rm -T seed 2>&1 |
        ForEach-Object { Write-Host $_.ToString() }
    $seedExit = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($seedExit -ne 0) { throw 'Sample job seed failed; verified media objects were retained for a retry' }
    $result | Add-Member -MemberType NoteProperty -Name jobSeeded -Value $true
    [IO.File]::WriteAllText((Join-Path (Resolve-Path $OutputDirectory).Path 'local-seed-result.json'),
        ($result | ConvertTo-Json -Depth 6), [Text.UTF8Encoding]::new($false))
    return $result
} finally { Pop-Location }
