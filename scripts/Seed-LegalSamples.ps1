param(
    [string[]]$ComposeArguments = @(),
    [string]$CacheDirectory = '.artifacts/legal-samples',
    [string]$OutputDirectory = '.artifacts/legal-sample-seed'
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$savedCacheDirectory = $env:MOVIE_SAMPLE_CACHE_DIR
Push-Location $repoRoot

function Get-FileIntegrity([string]$Path) {
    $algorithm = [Security.Cryptography.SHA256]::Create()
    $stream = [IO.File]::OpenRead($Path)
    try { $digest = $algorithm.ComputeHash($stream) }
    finally { $stream.Dispose(); $algorithm.Dispose() }
    return [pscustomobject]@{
        Bytes = (Get-Item -LiteralPath $Path).Length
        Sha256 = [BitConverter]::ToString($digest).Replace('-', '').ToLowerInvariant()
        ChecksumSHA256 = [Convert]::ToBase64String($digest)
    }
}

function Invoke-SeedS3([string[]]$AwsArguments, [string[]]$MissingCodes = @()) {
    # Capture native stderr separately: Compose progress must never enter AWS JSON output.
    $ErrorActionPreference = 'Continue'
    $errorFile = Join-Path $script:outputPath ([guid]::NewGuid().ToString('N') + '.stderr')
    try {
        $result = & docker compose @ComposeArguments --profile tools run --rm -T --no-deps seed-media `
            --endpoint-url http://minio:9000 --no-cli-pager --cli-connect-timeout 5 --cli-read-timeout 30 `
            @AwsArguments 2>$errorFile
        $commandExit = $LASTEXITCODE
        $errorText = if (Test-Path -LiteralPath $errorFile) { Get-Content -LiteralPath $errorFile -Raw } else { '' }
        if ($commandExit -ne 0) {
            foreach ($code in $MissingCodes) {
                if ($errorText -match ('\(' + [regex]::Escape($code) + '\)')) {
                    return [pscustomobject]@{ MissingCode = $code; Data = $null }
                }
            }
            # Do not include credential-bearing process environment or full command arguments.
            throw "S3 operation failed ($($AwsArguments[0]) $($AwsArguments[1]), exit $commandExit): $errorText"
        }
        $json = ($result -join "`n").Trim()
        $data = if ($json) { $json | ConvertFrom-Json -ErrorAction Stop } else { $null }
        return [pscustomobject]@{ MissingCode = $null; Data = $data }
    } finally {
        if (Test-Path -LiteralPath $errorFile) { Remove-Item -LiteralPath $errorFile }
    }
}

function Get-SeedObject([string]$Key) {
    return Invoke-SeedS3 -AwsArguments @('s3api', 'head-object', '--bucket', $script:manifest.bucket,
        '--key', $Key, '--checksum-mode', 'ENABLED', '--output', 'json') -MissingCodes @('404')
}

function Confirm-SeedObject($Object, $Integrity, [string]$ContentType, [string]$Key) {
    if ($Object.ContentLength -ne $Integrity.Bytes -or
        $Object.ChecksumSHA256 -cne $Integrity.ChecksumSHA256 -or $Object.ContentType -cne $ContentType) {
        throw "Refusing to overwrite existing object with unexpected integrity or content type: $Key"
    }
}

try {
    $manifestPath = Join-Path $repoRoot 'infrastructure/docker/sample-seed/sintel-trailer.json'
    # Stable UTF-8/LF metadata makes repeat seeding independent of Git checkout line endings.
    $manifestJson = [IO.File]::ReadAllText($manifestPath).Replace("`r`n", "`n")
    $script:manifest = $manifestJson | ConvertFrom-Json
    $sourceUri = [uri]$script:manifest.source.url
    if ($script:manifest.schemaVersion -ne 1 -or $script:manifest.bucket -cne 'movie-platform-samples' -or
        $sourceUri.Scheme -ne 'https' -or $sourceUri.Host -ne 'download.blender.org' -or
        $script:manifest.source.fileName -cne 'sintel_trailer-480p.mp4' -or
        $script:manifest.video.key -cne 'sintel/trailer-480p.mp4' -or
        $script:manifest.manifest.key -cne 'sintel/manifest.json') {
        throw 'Unsupported legal sample manifest or source'
    }
    New-Item -ItemType Directory -Force $CacheDirectory, $OutputDirectory | Out-Null
    $cachePath = (Resolve-Path $CacheDirectory).Path
    $script:outputPath = (Resolve-Path $OutputDirectory).Path
    $env:MOVIE_SAMPLE_CACHE_DIR = $cachePath
    $videoPath = Join-Path $cachePath $script:manifest.source.fileName
    $downloaded = $false
    if (-not (Test-Path -LiteralPath $videoPath)) {
        $partialPath = Join-Path $cachePath ([guid]::NewGuid().ToString('N') + '.download')
        try {
            $curl = Get-Command curl.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
            if (-not $curl) { $curl = Get-Command curl -CommandType Application | Select-Object -First 1 }
            $ErrorActionPreference = 'Continue'
            & $curl.Source --fail --location --proto '=https' --proto-redir '=https' --connect-timeout 10 `
                --max-time 90 --retry 1 --max-filesize $script:manifest.video.bytes --silent --show-error `
                --output $partialPath $script:manifest.source.url 2>&1 | ForEach-Object { Write-Host $_.ToString() }
            $downloadExit = $LASTEXITCODE
            $ErrorActionPreference = 'Stop'
            if ($downloadExit -ne 0) { throw 'Legal sample download failed; no objects were written' }
            $downloadIntegrity = Get-FileIntegrity $partialPath
            if ($downloadIntegrity.Bytes -ne $script:manifest.video.bytes -or
                $downloadIntegrity.Sha256 -cne $script:manifest.video.sha256) {
                throw 'Downloaded legal sample checksum or size does not match its manifest'
            }
            Move-Item -LiteralPath $partialPath -Destination $videoPath -Force
            $downloaded = $true
        } finally {
            if (Test-Path -LiteralPath $partialPath) { Remove-Item -LiteralPath $partialPath }
        }
    }
    $videoIntegrity = Get-FileIntegrity $videoPath
    if ($videoIntegrity.Bytes -ne $script:manifest.video.bytes -or
        $videoIntegrity.Sha256 -cne $script:manifest.video.sha256) {
        throw 'Cached legal sample checksum or size does not match its manifest; no objects were written'
    }
    $cachedManifestPath = Join-Path $cachePath 'sintel-manifest.json'
    [IO.File]::WriteAllText($cachedManifestPath, $manifestJson, [Text.UTF8Encoding]::new($false))
    $manifestIntegrity = Get-FileIntegrity $cachedManifestPath

    $bucket = Invoke-SeedS3 -AwsArguments @('s3api', 'head-bucket', '--bucket', $script:manifest.bucket) -MissingCodes @('404')
    if ($bucket.MissingCode) {
        Invoke-SeedS3 -AwsArguments @('s3api', 'create-bucket', '--bucket', $script:manifest.bucket) | Out-Null
    }
    $policy = Invoke-SeedS3 -AwsArguments @('s3api', 'get-bucket-policy', '--bucket', $script:manifest.bucket) `
        -MissingCodes @('NoSuchBucketPolicy')
    if (-not $policy.MissingCode) { throw 'Refusing to change an existing bucket policy; the sample bucket must be private' }

    $objects = @(
        @{ Key = $script:manifest.video.key; Body = '/aws/input/' + $script:manifest.source.fileName;
            Integrity = $videoIntegrity; ContentType = $script:manifest.video.contentType },
        @{ Key = $script:manifest.manifest.key; Body = '/aws/input/sintel-manifest.json';
            Integrity = $manifestIntegrity; ContentType = $script:manifest.manifest.contentType }
    )
    # Preflight every existing key before creating either object.
    foreach ($object in $objects) {
        $object.Head = Get-SeedObject $object.Key
        if (-not $object.Head.MissingCode) {
            Confirm-SeedObject $object.Head.Data $object.Integrity $object.ContentType $object.Key
        }
    }
    $created = 0
    $unchanged = 0
    foreach ($object in $objects) {
        if ($object.Head.MissingCode) {
            $put = Invoke-SeedS3 -AwsArguments @('s3api', 'put-object', '--bucket', $script:manifest.bucket,
                '--key', $object.Key, '--body', $object.Body, '--content-type', $object.ContentType,
                '--checksum-algorithm', 'SHA256', '--checksum-sha256', $object.Integrity.ChecksumSHA256,
                # Keep the wildcard attached to its option: Unix native argument passing expands a bare '*'.
                '--if-none-match=*') -MissingCodes @('PreconditionFailed', '412')
            if ($put.MissingCode) { $unchanged++ } else { $created++ }
        } else { $unchanged++ }
        $object.Head = Get-SeedObject $object.Key
        if ($object.Head.MissingCode) { throw "Seeded object is missing: $($object.Key)" }
        Confirm-SeedObject $object.Head.Data $object.Integrity $object.ContentType $object.Key
        $anonymous = Invoke-SeedS3 -AwsArguments @('s3api', 'head-object', '--bucket', $script:manifest.bucket,
            '--key', $object.Key, '--no-sign-request') -MissingCodes @('403')
        if (-not $anonymous.MissingCode) { throw "Anonymous access to sample object was allowed: $($object.Key)" }
    }
    $result = [pscustomobject]@{
        sampleId = $script:manifest.sampleId; bucket = $script:manifest.bucket
        created = $created; unchanged = $unchanged; downloaded = $downloaded
        videoSha256 = $videoIntegrity.Sha256
        videoLastModified = $objects[0].Head.Data.LastModified
        manifestLastModified = $objects[1].Head.Data.LastModified
        anonymousReadBlocked = $true
    }
    [IO.File]::WriteAllText((Join-Path $script:outputPath 'seed-result.json'),
        ($result | ConvertTo-Json -Depth 6), [Text.UTF8Encoding]::new($false))
    Write-Host "Legal sample seed: $created created, $unchanged unchanged; anonymous reads denied"
    return $result
} finally {
    $env:MOVIE_SAMPLE_CACHE_DIR = $savedCacheDirectory
    Pop-Location
}
