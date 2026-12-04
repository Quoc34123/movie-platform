param(
    [switch]$SkipBuild,
    [string]$OutputDirectory = '.artifacts/foundation-operations'
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
Push-Location $repoRoot
$projectName = 'movie-ops-' + [guid]::NewGuid().ToString('N').Substring(0, 10)
$savedEnvironment = @{}
$overrideFile = $null

function Get-FreePort {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $listener.Start()
    try { return $listener.LocalEndpoint.Port } finally { $listener.Stop() }
}

function Invoke-Compose {
    # Keep this a simple function: advanced-function common flags consume native -d/-v switches.
    $Arguments = $args
    # Windows PowerShell 5 treats native stderr progress as errors; use the exit code instead.
    $ErrorActionPreference = 'Continue'
    & docker compose @script:composeArguments @Arguments 2>&1 | ForEach-Object { $_.ToString() }
    if ($LASTEXITCODE -ne 0) { throw "Compose failed: $($Arguments -join ' ')" }
}

function Assert-Condition([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

function Invoke-EmailPost([string]$Path, [hashtable]$Body, $Session) {
    $csrf = Invoke-RestMethod "$baseUrl/api/v1/auth/csrf" -WebSession $Session
    Invoke-RestMethod "$baseUrl/api/v1/auth/$Path" -Method Post -WebSession $Session `
        -Headers @{ 'X-CSRF-TOKEN' = $csrf.token } -ContentType 'application/json' -Body ($Body | ConvertTo-Json)
}

function Assert-HttpFailure([int]$Expected, [scriptblock]$Action) {
    $actual = 0
    try { $null = & $Action }
    catch { if ($_.Exception.Response) { $actual = [int]$_.Exception.Response.StatusCode } else { throw } }
    Assert-Condition ($actual -eq $Expected) "Expected HTTP $Expected, received $actual"
}

function Wait-EmailToken([string]$Recipient, [string]$Subject) {
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        $mail = Invoke-RestMethod "http://127.0.0.1:$mailpitPort/api/v1/messages?limit=100"
        $message = $mail.messages | Where-Object { $_.Subject -eq $Subject -and @($_.To | Where-Object Address -eq $Recipient).Count -gt 0 } | Select-Object -First 1
        if ($message) {
            $detail = Invoke-RestMethod "http://127.0.0.1:$mailpitPort/api/v1/message/$($message.ID)"
            $match = [regex]::Match($detail.Text, '#token=([A-Za-z0-9_-]{43})(?:\s|$)')
            Assert-Condition $match.Success 'Email has no valid single-use fragment token'
            return $match.Groups[1].Value
        }
        Start-Sleep -Seconds 1
    }
    throw 'Worker email was not captured within thirty attempts'
}

try {
    if (-not (Test-Path (Join-Path $repoRoot 'scripts/Seed-Local.ps1'))) {
        throw 'Local sample orchestration has not been implemented'
    }
    New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
    $outputPath = (Resolve-Path $OutputDirectory).Path
    $backendImage = "$projectName-backend`:local"
    $frontendImage = "$projectName-web`:latest"
    if ($SkipBuild) {
        $previousImages = Get-Content -LiteralPath (Join-Path $outputPath 'images.json') -Raw | ConvertFrom-Json
        $backendImage = $previousImages.backend
        $frontendImage = $previousImages.frontend
    }
    # Explicitly use example values in this process; never consume developer production credentials.
    foreach ($line in Get-Content .env.example) {
        if ($line -match '^([A-Z_]+)=(.*)$') {
            $key = $Matches[1]
            $savedEnvironment[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
            [Environment]::SetEnvironmentVariable($key, $Matches[2], 'Process')
        }
    }
    $webPort = Get-FreePort
    $prometheusPort = Get-FreePort
    $grafanaPort = Get-FreePort
    $mailpitPort = Get-FreePort
    $grafanaPassword = [guid]::NewGuid().ToString('N')
    $overrideFile = Join-Path $outputPath "$projectName.override.yml"
    @"
services:
  api-1:
    image: $backendImage
  api-2:
    image: $backendImage
  worker:
    image: $backendImage
  web:
    image: $frontendImage
    ports: !override ["127.0.0.1:${webPort}:8080"]
  postgres:
    ports: !override []
  redis:
    ports: !override []
  minio:
    ports: !override []
  mailpit:
    ports: !override ["127.0.0.1:${mailpitPort}:8025"]
  prometheus:
    ports: !override ["127.0.0.1:${prometheusPort}:9090"]
  grafana:
    ports: !override ["127.0.0.1:${grafanaPort}:3000"]
    environment:
      GF_SECURITY_ADMIN_USER: operations-smoke
      GF_SECURITY_ADMIN_PASSWORD: $grafanaPassword
"@ | Set-Content -LiteralPath $overrideFile -Encoding utf8
    $script:composeArguments = @('--progress', 'plain', '--env-file', '.env.example', '-p', $projectName,
        '-f', 'docker-compose.yml', '-f', $overrideFile)

    Write-Host "Starting isolated project $projectName (logs: $outputPath)"
    if (-not $SkipBuild) {
        Invoke-Compose build *> (Join-Path $outputPath 'build.log')
    }
    @{ project = $projectName; backend = $backendImage; frontend = $frontendImage } |
        ConvertTo-Json | Set-Content (Join-Path $outputPath 'images.json')
    Invoke-Compose up -d --wait --wait-timeout 480 *> (Join-Path $outputPath 'startup.log')
    $baseUrl = "http://127.0.0.1:$webPort"
    $frontend = Invoke-WebRequest -Uri "$baseUrl/" -UseBasicParsing
    Assert-Condition ($frontend.StatusCode -eq 200 -and $frontend.Content -match '<html') 'Frontend unavailable'

    Write-Host 'Checking saved API contract requests against the real Nginx proxy'
    $ErrorActionPreference = 'Continue'
    & postman collection run postman/collections/foundation --env-var "base_url=$baseUrl" `
        --no-report-events 2>&1 |
        ForEach-Object { $_.ToString() } | Set-Content (Join-Path $outputPath 'postman.log')
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { throw 'Postman assertions failed; inspect postman.log' }
    Write-Host 'Checking Identity authentication through both API instances'
    $ErrorActionPreference = 'Continue'
    & postman collection run postman/collections/identity-auth --env-var "base_url=$baseUrl" `
        --no-report-events 2>&1 |
        ForEach-Object { $_.ToString() } | Set-Content (Join-Path $outputPath 'identity-auth-postman.log')
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { throw 'Identity Postman assertions failed; inspect identity-auth-postman.log' }
    Write-Host 'Checking owned profile CRUD through the real Nginx proxy'
    $ErrorActionPreference = 'Continue'
    & postman collection run postman/collections/identity-profiles --env-var "base_url=$baseUrl" `
        --no-report-events 2>&1 |
        ForEach-Object { $_.ToString() } | Set-Content (Join-Path $outputPath 'identity-profiles-postman.log')
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { throw 'Identity profile assertions failed; inspect identity-profiles-postman.log' }
    Write-Host 'Checking Catalog public reads and admin denial through the real Nginx proxy'
    $ErrorActionPreference = 'Continue'
    & postman collection run postman/collections/catalog-core --env-var "base_url=$baseUrl" `
        --no-report-events 2>&1 |
        ForEach-Object { $_.ToString() } | Set-Content (Join-Path $outputPath 'catalog-core-postman.log')
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { throw 'Catalog contract assertions failed; inspect catalog-core-postman.log' }
    # Keep a separate live session in memory to prove logout actually revokes during the outage.
    $outageCsrf = Invoke-RestMethod "$baseUrl/api/v1/auth/csrf" -SessionVariable outageSession
    $outageCredentials = @{ email = ('outage-' + [guid]::NewGuid().ToString('N') + '@example.com');
        password = ('Test-only-' + [guid]::NewGuid().ToString('N')); name = 'Outage Viewer' } | ConvertTo-Json
    $outageHeaders = @{ 'X-CSRF-TOKEN' = $outageCsrf.token }
    $null = Invoke-RestMethod "$baseUrl/api/v1/auth/register" -Method Post -WebSession $outageSession `
        -Headers $outageHeaders -ContentType 'application/json' -Body $outageCredentials
    $outageGrant = Invoke-RestMethod "$baseUrl/api/v1/auth/login" -Method Post -WebSession $outageSession `
        -Headers $outageHeaders -ContentType 'application/json' -Body $outageCredentials
    $outageCsrf = Invoke-RestMethod "$baseUrl/api/v1/auth/csrf" -WebSession $outageSession
    $outageHeaders = @{ 'X-CSRF-TOKEN' = $outageCsrf.token }
    $null = Invoke-RestMethod "$baseUrl/api/v1/auth/me" -Headers @{ Authorization = "Bearer $($outageGrant.accessToken)" }
    Write-Host 'Checking fail-closed authentication and available logout while Redis is stopped'
    Invoke-Compose stop redis *> (Join-Path $outputPath 'redis-outage.log')
    try {
        $ErrorActionPreference = 'Continue'
        & postman collection run postman/collections/identity-auth-outage --env-var "base_url=$baseUrl" `
            --no-report-events 2>&1 |
            ForEach-Object { $_.ToString() } | Set-Content (Join-Path $outputPath 'identity-outage-postman.log')
        $ErrorActionPreference = 'Stop'
        if ($LASTEXITCODE -ne 0) { throw 'Identity outage assertions failed; inspect identity-outage-postman.log' }
        $null = Invoke-RestMethod "$baseUrl/api/v1/auth/logout" -Method Post -WebSession $outageSession -Headers $outageHeaders
        $revokedStatus = 0
        try { $null = Invoke-RestMethod "$baseUrl/api/v1/auth/me" -Headers @{ Authorization = "Bearer $($outageGrant.accessToken)" } }
        catch { if ($_.Exception.Response) { $revokedStatus = [int]$_.Exception.Response.StatusCode } else { throw } }
        Assert-Condition ($revokedStatus -eq 401) 'Outage logout failed to revoke the live bearer session'
        'Live session usable before outage; logout succeeded with Redis stopped; bearer denied with 401.' |
            Set-Content (Join-Path $outputPath 'identity-outage-revocation.log')
    } finally {
        Invoke-Compose up -d --wait --wait-timeout 60 redis *> (Join-Path $outputPath 'redis-recovery.log')
    }
    Write-Host 'Checking email API contract and SMTP outage/recovery with the real worker'
    $ErrorActionPreference = 'Continue'
    & postman collection run postman/collections/identity-email --env-var "base_url=$baseUrl" --no-report-events 2>&1 |
        ForEach-Object { $_.ToString() } | Set-Content (Join-Path $outputPath 'identity-email-postman.log')
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { throw 'Identity email contract assertions failed' }
    $mailSession = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $mailEmail = 'mail-' + [guid]::NewGuid().ToString('N') + '@example.com'
    $mailPassword = 'Test-only-' + [guid]::NewGuid().ToString('N')
    $replacementPassword = 'Reset-only-' + [guid]::NewGuid().ToString('N')
    Invoke-Compose stop mailpit *> (Join-Path $outputPath 'email-outage.log')
    try {
        $null = Invoke-EmailPost 'register' @{ email = $mailEmail; password = $mailPassword; name = 'Email Viewer' } $mailSession
        $emailFailed = $false
        for ($attempt = 0; $attempt -lt 15; $attempt++) {
            $failed = Invoke-Compose exec -T postgres psql -U movie_user -d movie_platform -tAc `
                "SELECT count(*) FROM platform_jobs WHERE type='identity.email' AND attempts>0 AND status='queued' AND payload->>'tokenId' IN (SELECT t.id::text FROM identity_email_tokens t JOIN identity_accounts a ON a.id=t.account_id WHERE a.email='$mailEmail')"
            if (($failed -join '').Trim() -eq '1') { $emailFailed = $true; break }
            Start-Sleep -Seconds 1
        }
        Assert-Condition $emailFailed 'Registration did not retain a retryable email job during SMTP failure'
    } finally {
        Invoke-Compose up -d --wait --wait-timeout 60 mailpit *> (Join-Path $outputPath 'email-recovery.log')
    }
    $verification = Wait-EmailToken $mailEmail 'Verify your email'
    $null = Invoke-EmailPost 'verification/confirm' @{ token = $verification } $mailSession
    Assert-HttpFailure 400 { Invoke-EmailPost 'verification/confirm' @{ token = $verification } $mailSession }
    $mailGrant = Invoke-EmailPost 'login' @{ email = $mailEmail; password = $mailPassword } $mailSession
    $mailMe = Invoke-RestMethod "$baseUrl/api/v1/auth/me" -Headers @{ Authorization = "Bearer $($mailGrant.accessToken)" }
    Assert-Condition ($mailMe.emailVerified -eq $true) 'Email confirmation did not verify the owned account'
    $null = Invoke-EmailPost 'password/forgot' @{ email = $mailEmail } $mailSession
    $reset = Wait-EmailToken $mailEmail 'Reset your password'
    $null = Invoke-EmailPost 'password/reset' @{ token = $reset; password = $replacementPassword } $mailSession
    Assert-HttpFailure 400 { Invoke-EmailPost 'password/reset' @{ token = $reset; password = $replacementPassword } $mailSession }
    Assert-HttpFailure 401 { Invoke-RestMethod "$baseUrl/api/v1/auth/me" -Headers @{ Authorization = "Bearer $($mailGrant.accessToken)" } }
    Assert-HttpFailure 401 { Invoke-EmailPost 'login' @{ email = $mailEmail; password = $mailPassword } $mailSession }
    $newGrant = Invoke-EmailPost 'login' @{ email = $mailEmail; password = $replacementPassword } $mailSession
    Assert-Condition ($newGrant.tokenType -eq 'Bearer') 'Replacement password did not authenticate'
    'PASS: SMTP failure kept registration/job; worker retry delivered verification; confirmation/reset single-use; old JWT/password denied; replacement login succeeded.' |
        Set-Content (Join-Path $outputPath 'identity-email-flow.log')
    $curlCommand = Get-Command curl.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $curlCommand) { $curlCommand = Get-Command curl -CommandType Application | Select-Object -First 1 }
    $nullDevice = if ($env:OS -eq 'Windows_NT') { 'NUL' } else { '/dev/null' }
    foreach ($path in @('/actuator/health', '/ACTUATOR/prometheus', '/api/actuator/prometheus',
            '/api//actuator/prometheus', '/api/../actuator/prometheus', '/api/%2e%2e/actuator/prometheus')) {
        $status = & $curlCommand.Source --path-as-is --silent --output $nullDevice --write-out '%{http_code}' "$baseUrl$path"
        Assert-Condition ($LASTEXITCODE -eq 0 -and $status -eq '404') "Operational path exposed: $path ($status)"
    }

    $seedArguments = @{ ComposeArguments = $script:composeArguments;
        CacheDirectory = (Join-Path $outputPath 'sample-cache');
        OutputDirectory = (Join-Path $outputPath 'sample-seed') }
    $badSeedArguments = $seedArguments.Clone()
    $badSeedArguments.CacheDirectory = Join-Path $outputPath 'invalid-sample-cache'
    New-Item -ItemType Directory -Force $badSeedArguments.CacheDirectory | Out-Null
    [IO.File]::WriteAllText((Join-Path $badSeedArguments.CacheDirectory 'sintel_trailer-480p.mp4'), 'invalid source')
    $seedFailure = $null
    try { & (Join-Path $repoRoot 'scripts/Seed-Local.ps1') @badSeedArguments | Out-Null }
    catch { $seedFailure = $_.Exception.Message }
    Assert-Condition ($seedFailure -match 'checksum') 'Bad sample cache must fail before job seeding'
    $jobsBeforeSeed = Invoke-Compose exec -T postgres psql -U movie_user -d movie_platform -tAc `
        "SELECT count(*) FROM platform_jobs WHERE deduplication_key = 'foundation-seed-v1'"
    Assert-Condition (($jobsBeforeSeed -join '').Trim() -eq '0') 'Failed media validation enqueued a job'
    $firstSeed = & (Join-Path $repoRoot 'scripts/Seed-Local.ps1') @seedArguments
    $secondSeed = & (Join-Path $repoRoot 'scripts/Seed-Local.ps1') @seedArguments
    Assert-Condition ($firstSeed.created -eq 2 -and $secondSeed.created -eq 0 -and $secondSeed.unchanged -eq 2) 'Sample seed must be repeatable'
    Assert-Condition ($firstSeed.videoLastModified -eq $secondSeed.videoLastModified -and
        $firstSeed.manifestLastModified -eq $secondSeed.manifestLastModified) 'Sample seed rewrote an object'
    Assert-Condition $secondSeed.anonymousReadBlocked 'Sample objects must remain private'
    $firstSeed, $secondSeed | ConvertTo-Json -Depth 8 | Set-Content (Join-Path $outputPath 'sample-seed-results.json')
    $jobSucceeded = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        $jobStatus = Invoke-Compose exec -T postgres psql -U movie_user -d movie_platform -tAc `
            "SELECT status FROM platform_jobs WHERE deduplication_key = 'foundation-seed-v1'"
        if (($jobStatus -join '').Trim() -eq 'succeeded') { $jobSucceeded = $true; break }
        Start-Sleep -Seconds 1
    }
    Assert-Condition $jobSucceeded 'Sample job did not succeed'
    $jobCount = Invoke-Compose exec -T postgres psql -U movie_user -d movie_platform -tAc `
        "SELECT count(*) FROM platform_jobs WHERE deduplication_key = 'foundation-seed-v1'"
    Assert-Condition (($jobCount -join '').Trim() -eq '1') 'Repeated seed must create only one no-op job'

    Write-Host 'Checking both Prometheus scrape targets and the provisioned Grafana dashboard'
    $targetsReady = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        $targets = Invoke-RestMethod "http://127.0.0.1:$prometheusPort/api/v1/targets"
        $apis = @($targets.data.activeTargets | Where-Object { $_.labels.job -eq 'movie-api' })
        if ($apis.Count -eq 2 -and @($apis | Where-Object health -ne 'up').Count -eq 0) {
            $targetsReady = $true
            break
        }
        Start-Sleep -Seconds 2
    }
    Assert-Condition $targetsReady 'Both API metrics targets must be healthy'
    $targets | ConvertTo-Json -Depth 12 | Set-Content (Join-Path $outputPath 'prometheus-targets.json')
    $credentials = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("operations-smoke:$grafanaPassword"))
    $dashboard = $null
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        try {
            $dashboard = Invoke-RestMethod "http://127.0.0.1:$grafanaPort/api/dashboards/uid/movie-foundation" `
                -Headers @{ Authorization = "Basic $credentials" }
            break
        } catch { Start-Sleep -Seconds 2 }
    }
    Assert-Condition ($dashboard.dashboard.uid -eq 'movie-foundation') 'Provisioned dashboard not available'

    $requestId = 'smoke-' + [guid]::NewGuid().ToString('N')
    $response = Invoke-WebRequest "$baseUrl/api/v1/health?token=never-log-this" `
        -Headers @{ 'X-Request-ID' = $requestId } -UseBasicParsing
    $correlationHeaders = @($response.Headers['X-Request-ID'])
    Assert-Condition ($correlationHeaders.Count -eq 1 -and $correlationHeaders[0] -ceq $requestId) 'Correlation header changed'
    $apiLogs = Invoke-Compose logs --no-color --no-log-prefix api-1 api-2
    $requestLog = @($apiLogs | ForEach-Object {
        try {
            $entry = $_ | ConvertFrom-Json -ErrorAction Stop
            if ($entry.requestId -eq $requestId -and $entry.message -eq 'HTTP request completed') { $entry }
        } catch { }
    })
    Assert-Condition ($requestLog.Count -eq 1 -and $requestLog[0].status -eq 200) 'Correlated JSON log missing'
    Assert-Condition (-not (($apiLogs -join "`n").Contains('never-log-this'))) 'Query value leaked to logs'
    $requestLog | ConvertTo-Json | Set-Content (Join-Path $outputPath 'request-log.json')
    Write-Host 'PASS: API contract, private operations, worker seed, both scrape targets, dashboard and JSON request correlation'
} finally {
    if ($script:composeArguments) {
        try {
            Invoke-Compose logs --no-color *> (Join-Path $outputPath 'compose.log')
        } finally {
            Invoke-Compose down -v --remove-orphans *> (Join-Path $outputPath 'cleanup.log')
        }
    }
    if ($overrideFile -and (Test-Path -LiteralPath $overrideFile)) {
        Remove-Item -LiteralPath $overrideFile
    }
    foreach ($key in $savedEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($key, $savedEnvironment[$key], 'Process')
    }
    Pop-Location
}
