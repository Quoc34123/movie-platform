$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$evidence = Join-Path $repoRoot '.artifacts/media-storage-init-test'
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
$project = 'media-init-test-' + [Guid]::NewGuid().ToString('N').Substring(0, 10)
$override = Join-Path $evidence 'compose.yml'
$policyPath = Join-Path $evidence 'public-policy.json'
$policyMount = $policyPath.Replace('\','/')
@"
services:
  minio:
    ports: !override
      - '127.0.0.1::9000'
  storage-admin:
    volumes:
      - '${policyMount}:/fixture-policy.json:ro'
"@ | Set-Content -LiteralPath $override -Encoding utf8
@'
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":"*","Action":"s3:GetObject","Resource":"arn:aws:s3:::movie-platform-media/*"}]}
'@ | Set-Content -LiteralPath $policyPath -Encoding ascii
$composeArgs = @('--env-file', (Join-Path $repoRoot '.env.example'), '--project-name', $project, '-f', (Join-Path $repoRoot 'docker-compose.yml'), '-f', $override)
Push-Location $repoRoot
try {
    $ErrorActionPreference = 'Continue'
    & docker compose @composeArgs up -d minio *> (Join-Path $evidence 'startup.log')
    $startCode = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($startCode -ne 0) { throw 'Could not start fixture MinIO' }
    $address = (& docker compose @composeArgs port minio 9000).Trim()
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        try { $null = Invoke-WebRequest -UseBasicParsing "http://$address/minio/health/ready" -TimeoutSec 2; $ready = $true; break }
        catch { Start-Sleep -Milliseconds 500 }
    }
    if (-not $ready) { throw 'Fixture MinIO did not become ready' }
    & (Join-Path $repoRoot 'scripts/Initialize-MediaStorage.ps1') -ComposeArguments $composeArgs
    & (Join-Path $repoRoot 'scripts/Initialize-MediaStorage.ps1') -ComposeArguments $composeArgs
    $ErrorActionPreference = 'Continue'
    & docker compose @composeArgs --profile tools run --rm -T --no-deps storage-admin --endpoint-url http://minio:9000 --no-cli-pager s3api put-bucket-policy --bucket movie-platform-media --policy file:///fixture-policy.json *> (Join-Path $evidence 'policy.log')
    $policyCode = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($policyCode -ne 0) { throw 'Could not set fixture policy for refusal test' }
    $refused = $false
    try { & (Join-Path $repoRoot 'scripts/Initialize-MediaStorage.ps1') -ComposeArguments $composeArgs }
    catch { if ($_.Exception.Message -match 'Refusing media bucket with an existing policy') { $refused = $true } else { throw } }
    if (-not $refused) { throw 'Initialization did not refuse an existing access policy' }
    $ErrorActionPreference = 'Continue'
    & docker compose @composeArgs --profile tools run --rm -T --no-deps storage-admin --endpoint-url http://minio:9000 --no-cli-pager s3api get-bucket-policy --bucket movie-platform-media *> (Join-Path $evidence 'retained-policy.log')
    $readCode = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($readCode -ne 0) { throw 'Initialization changed the existing policy' }
    'PASS: private Media bucket create/repeat and refusal to change an existing policy.' | Tee-Object -FilePath (Join-Path $evidence 'summary.txt')
} finally {
    $ErrorActionPreference = 'Continue'
    & docker compose @composeArgs down --volumes --remove-orphans *> (Join-Path $evidence 'cleanup.log')
    Pop-Location
}
