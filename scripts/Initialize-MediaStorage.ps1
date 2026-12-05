param([string[]]$ComposeArguments = @())

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$evidence = Join-Path $repoRoot '.artifacts/media-storage-init'
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
Push-Location $repoRoot
try {
    function Invoke-StorageAdmin([string[]]$Arguments, [string[]]$MissingCodes = @()) {
        $errorFile = Join-Path $evidence ([Guid]::NewGuid().ToString('N') + '.stderr')
        $ErrorActionPreference = 'Continue'
        try {
            $null = & docker compose @ComposeArguments --profile tools run --rm -T --no-deps storage-admin `
                --endpoint-url http://minio:9000 --no-cli-pager --cli-connect-timeout 2 --cli-read-timeout 8 @Arguments 2>$errorFile
            $code = $LASTEXITCODE
            $message = [IO.File]::ReadAllText($errorFile)
            if ($code -eq 0) { return $true }
            foreach ($missing in $MissingCodes) { if ($message -match ('\(' + [regex]::Escape($missing) + '\)')) { return $false } }
            throw "Storage initialization failed ($($Arguments[0]) $($Arguments[1])); verify credentials and MinIO readiness."
        } finally { Remove-Item -LiteralPath $errorFile -ErrorAction SilentlyContinue }
    }
    $bucket = 'movie-platform-media'
    $exists = Invoke-StorageAdmin -Arguments @('s3api','head-bucket','--bucket',$bucket) -MissingCodes @('404','NoSuchBucket')
    if (-not $exists) {
        $null = Invoke-StorageAdmin -Arguments @('s3api','create-bucket','--bucket',$bucket) -MissingCodes @('BucketAlreadyOwnedByYou')
    }
    $policyExists = Invoke-StorageAdmin -Arguments @('s3api','get-bucket-policy','--bucket',$bucket) -MissingCodes @('NoSuchBucketPolicy')
    if ($policyExists) { throw 'Refusing media bucket with an existing policy. Review its access before using uploads; no policy was changed.' }
    'Private Media bucket initialized; no existing policy changed.'
} finally { Pop-Location }
