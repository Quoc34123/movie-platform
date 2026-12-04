param([string]$OutputDirectory = '.artifacts/legal-sample-seed')

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$project = 'movie-sample-' + [guid]::NewGuid().ToString('N').Substring(0, 10)
$savedEnvironment = @{}
$overrideFile = $null
Push-Location $repoRoot

function Assert-Seed([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

function Invoke-TestCompose {
    $ErrorActionPreference = 'Continue'
    $errorFile = Join-Path $outputPath ([guid]::NewGuid().ToString('N') + '.stderr')
    try {
        $result = & docker compose @script:composeArguments @args 2>$errorFile
        $commandExit = $LASTEXITCODE
        $errorText = if (Test-Path -LiteralPath $errorFile) { Get-Content -LiteralPath $errorFile -Raw } else { '' }
        if ($commandExit -ne 0) { throw "Compose failed: $errorText" }
        return $result
    } finally {
        if (Test-Path -LiteralPath $errorFile) { Remove-Item -LiteralPath $errorFile }
    }
}

function Expect-SeedFailure([scriptblock]$Action, [string]$MessagePattern) {
    $failure = $null
    try { & $Action | Out-Null } catch { $failure = $_.Exception.Message }
    Assert-Seed ($failure -match $MessagePattern) "Expected '$MessagePattern', received '$failure'"
}

try {
    Assert-Seed (Test-Path scripts/Seed-LegalSamples.ps1) 'Legal sample seeder has not been implemented'
    New-Item -ItemType Directory -Force $OutputDirectory | Out-Null
    $outputPath = (Resolve-Path $OutputDirectory).Path
    $cache = Join-Path $outputPath 'cache'
    foreach ($line in Get-Content .env.example) {
        if ($line -match '^([A-Z_]+)=(.*)$') {
            $key = $Matches[1]
            $savedEnvironment[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
            [Environment]::SetEnvironmentVariable($key, $Matches[2], 'Process')
        }
    }
    $savedEnvironment['MOVIE_SAMPLE_CACHE_DIR'] = $env:MOVIE_SAMPLE_CACHE_DIR
    New-Item -ItemType Directory -Force $cache | Out-Null
    $env:MOVIE_SAMPLE_CACHE_DIR = $cache
    $overrideFile = Join-Path $outputPath "$project.override.yml"
    @'
services:
  minio:
    ports: !override []
'@ | Set-Content -LiteralPath $overrideFile -Encoding utf8
    $script:composeArguments = @('--progress', 'plain', '--env-file', '.env.example', '-p', $project,
        '-f', 'docker-compose.yml', '-f', $overrideFile)
    Invoke-TestCompose up -d --wait --wait-timeout 120 minio | Out-Null

    $seedArguments = @{ ComposeArguments = $script:composeArguments; CacheDirectory = $cache;
        OutputDirectory = (Join-Path $outputPath 'seed') }
    $first = & ./scripts/Seed-LegalSamples.ps1 @seedArguments
    Assert-Seed ($first.created -eq 2 -and $first.unchanged -eq 0) 'First seed must create two objects'
    Assert-Seed $first.anonymousReadBlocked 'Sample objects must be private'
    $second = & ./scripts/Seed-LegalSamples.ps1 @seedArguments
    Assert-Seed ($second.created -eq 0 -and $second.unchanged -eq 2) 'Repeat seed must preserve both objects'
    Assert-Seed (-not $second.downloaded) 'Repeat seed must use its verified cache'
    Assert-Seed ($first.videoLastModified -eq $second.videoLastModified -and
        $first.manifestLastModified -eq $second.manifestLastModified) 'Repeat seed rewrote existing objects'

    # Retrieve the stored metadata, not just the checked-in input.
    $remoteManifest = Invoke-TestCompose --profile tools run --rm -T --no-deps seed-media s3 cp `
        s3://movie-platform-samples/sintel/manifest.json - --endpoint-url http://minio:9000 --no-progress
    $stored = ($remoteManifest -join "`n") | ConvertFrom-Json
    Assert-Seed ($stored.title -eq 'Sintel' -and $stored.year -eq 2010 -and $stored.kind -eq 'trailer') 'Movie fixture metadata missing'
    Assert-Seed ($stored.rights.attribution -match 'Blender Foundation' -and
        $stored.rights.licenseUrl -eq 'https://creativecommons.org/licenses/by/3.0/') 'Stored attribution/license missing'
    Assert-Seed ($stored.video.sha256 -eq $first.videoSha256) 'Stored video integrity metadata changed'

    $badCache = Join-Path $outputPath 'corrupt-cache'
    New-Item -ItemType Directory -Force $badCache | Out-Null
    [IO.File]::WriteAllText((Join-Path $badCache 'sintel_trailer-480p.mp4'), 'corrupted sample')
    $badArguments = $seedArguments.Clone()
    $badArguments.CacheDirectory = $badCache
    Expect-SeedFailure { & ./scripts/Seed-LegalSamples.ps1 @badArguments } 'checksum'

    $workingUser = $env:MINIO_ROOT_USER
    try {
        $env:MINIO_ROOT_USER = 'invalid-seed-user'
        Expect-SeedFailure { & ./scripts/Seed-LegalSamples.ps1 @seedArguments } 'S3 operation failed'
    } finally { $env:MINIO_ROOT_USER = $workingUser }

    # A seed must refuse to silently replace a policy, even in a development bucket.
    $policyFile = Join-Path $cache 'public-policy.json'
    [IO.File]::WriteAllText($policyFile, '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":"*","Action":"s3:GetObject","Resource":"arn:aws:s3:::movie-platform-samples/*"}]}')
    Invoke-TestCompose --profile tools run --rm -T --no-deps seed-media s3api put-bucket-policy `
        --bucket movie-platform-samples --policy file:///aws/input/public-policy.json `
        --endpoint-url http://minio:9000 | Out-Null
    Expect-SeedFailure { & ./scripts/Seed-LegalSamples.ps1 @seedArguments } 'existing bucket policy'
    # The failed seed must have left that policy in place; anonymous access proves it.
    Invoke-TestCompose --profile tools run --rm -T --no-deps seed-media s3api head-object `
        --bucket movie-platform-samples --key sintel/trailer-480p.mp4 --no-sign-request `
        --endpoint-url http://minio:9000 | Out-Null
    Invoke-TestCompose --profile tools run --rm -T --no-deps seed-media s3api delete-bucket-policy `
        --bucket movie-platform-samples --endpoint-url http://minio:9000 | Out-Null
    $afterFailures = & ./scripts/Seed-LegalSamples.ps1 @seedArguments
    Assert-Seed ($afterFailures.created -eq 0 -and $afterFailures.unchanged -eq 2 -and
        $afterFailures.videoLastModified -eq $first.videoLastModified) 'Failed seeds changed sample content'

    # Deliberately corrupt only the owned test project's object; the seeder must not repair by overwriting.
    $conflictFile = Join-Path $cache 'conflicting-video.bin'
    [IO.File]::WriteAllText($conflictFile, 'existing conflicting content')
    Invoke-TestCompose --profile tools run --rm -T --no-deps seed-media s3api put-object `
        --bucket movie-platform-samples --key sintel/trailer-480p.mp4 --body /aws/input/conflicting-video.bin `
        --content-type video/mp4 --checksum-algorithm SHA256 --endpoint-url http://minio:9000 | Out-Null
    Expect-SeedFailure { & ./scripts/Seed-LegalSamples.ps1 @seedArguments } 'existing object'
    $headOutput = Invoke-TestCompose --profile tools run --rm -T --no-deps seed-media s3api head-object `
        --bucket movie-platform-samples --key sintel/trailer-480p.mp4 --endpoint-url http://minio:9000
    $head = ($headOutput -join "`n") | ConvertFrom-Json
    Assert-Seed ($head.ContentLength -eq (Get-Item $conflictFile).Length) 'Conflicting object was overwritten'

    $first, $second, $afterFailures | ConvertTo-Json -Depth 8 |
        Set-Content (Join-Path $outputPath 'results.json') -Encoding utf8
    Write-Host 'PASS: legal source, stored attribution, integrity, private access, repeat seed and failure safety'
} finally {
    if ($script:composeArguments) {
        try { Invoke-TestCompose logs --no-color *> (Join-Path $outputPath 'compose.log') }
        finally { Invoke-TestCompose down -v --remove-orphans *> (Join-Path $outputPath 'cleanup.log') }
    }
    if ($overrideFile -and (Test-Path -LiteralPath $overrideFile)) { Remove-Item -LiteralPath $overrideFile }
    foreach ($key in $savedEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($key, $savedEnvironment[$key], 'Process')
    }
    Pop-Location
}
