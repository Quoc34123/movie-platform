param([string]$Jar = 'backend/target/backend-0.0.1-SNAPSHOT.jar')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$jarPath = (Resolve-Path (Join-Path $repoRoot $Jar)).Path
$suffix = [Guid]::NewGuid().ToString('N').Substring(0, 10)
$evidence = Join-Path $repoRoot ".artifacts/media-performance/api-$suffix"
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
$postgresName = "media-perf-pg-$suffix"
$redisName = "media-perf-redis-$suffix"
$minioName = "media-perf-minio-$suffix"
$networkName = "media-perf-$suffix"
$apiProcess = $null
$http = [System.Net.Http.HttpClient]::new()
$http.Timeout = [TimeSpan]::FromSeconds(60)
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$listener.Start(); $apiPort = $listener.LocalEndpoint.Port; $listener.Stop()

function Invoke-FixtureSql([string]$Sql) {
    & docker exec $postgresName psql -v ON_ERROR_STOP=1 -U movies -d movies -c $Sql | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Fixture SQL failed' }
}
function Send-Part($Part, [byte[]]$Bytes) {
    # Keep capabilities in memory; do not pass signed URLs to CLI logging.
    $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::Put, $Part.uploadUrl)
    $request.Content = [System.Net.Http.ByteArrayContent]::new($Bytes)
    try {
        foreach ($header in $Part.headers.PSObject.Properties) {
            if ($header.Name -eq 'content-length') { continue }
            if (-not $request.Headers.TryAddWithoutValidation($header.Name, [string]$header.Value)) {
                $request.Content.Headers.Remove($header.Name) | Out-Null
                $null = $request.Content.Headers.TryAddWithoutValidation($header.Name, [string]$header.Value)
            }
        }
        $response = $http.SendAsync($request).GetAwaiter().GetResult()
        try { if (-not $response.IsSuccessStatusCode) { throw 'Fixture part transfer failed' } }
        finally { $response.Dispose() }
    } finally { $request.Dispose() }
}

try {
    & docker network create $networkName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not create fixture network' }
    & docker run --rm -d --name $postgresName --memory 256m -e POSTGRES_DB=movies -e POSTGRES_USER=movies -e POSTGRES_PASSWORD=public-media-fixture -p '127.0.0.1::5432' postgres:17-alpine | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not start fixture PostgreSQL' }
    & docker run --rm -d --name $redisName --memory 96m -p '127.0.0.1::6379' redis:7-alpine | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not start fixture Redis' }
    & docker run --rm -d --name $minioName --memory 384m --network $networkName --network-alias minio -e MINIO_ROOT_USER=mediafixture -e MINIO_ROOT_PASSWORD=public-media-fixture-password -e MINIO_API_STALE_UPLOADS_EXPIRY=24h -e MINIO_API_STALE_UPLOADS_CLEANUP_INTERVAL=6h -p '127.0.0.1::9000' pgsty/minio:RELEASE.2026-08-04T00-00-00Z server /data | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not start fixture MinIO' }
    $postgresPort = ((& docker port $postgresName 5432) -split ':')[-1].Trim()
    $redisPort = ((& docker port $redisName 6379) -split ':')[-1].Trim()
    $minioPort = ((& docker port $minioName 9000) -split ':')[-1].Trim()
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        & docker exec $postgresName pg_isready -U movies -d movies *> $null
        if ($LASTEXITCODE -eq 0) { break }
        Start-Sleep -Milliseconds 500
    }
    $storageUrl = "http://localhost:$minioPort"
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        try { $null = Invoke-WebRequest "$storageUrl/minio/health/ready" -UseBasicParsing -TimeoutSec 2; break }
        catch { Start-Sleep -Milliseconds 500 }
    }
    & docker run --rm --memory 128m --network $networkName -e MC_HOST_fixture=http://mediafixture:public-media-fixture-password@minio:9000 --entrypoint mc pgsty/minio:RELEASE.2026-08-04T00-00-00Z mb fixture/media-perf-fixture | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not create fixture bucket' }
    # MinIO uses a native stale-upload sweep, rather than S3 AbortIncompleteMultipartUpload rules.
    $cleanupText = & docker run --rm --memory 128m --network $networkName -e MC_HOST_fixture=http://mediafixture:public-media-fixture-password@minio:9000 --entrypoint mc pgsty/minio:RELEASE.2026-08-04T00-00-00Z admin config get fixture api
    if ($LASTEXITCODE -ne 0) { throw 'Could not read fixture stale-upload cleanup configuration' }
    $cleanupConfig = $cleanupText -join ' '
    if ($cleanupConfig -notmatch 'stale_uploads_expiry="?24h' -or $cleanupConfig -notmatch 'stale_uploads_cleanup_interval="?6h') { throw 'Native incomplete-upload cleanup was not configured' }
    $apiArguments = @('-Xmx512m', '-jar', "`"$jarPath`"", '--spring.profiles.active=api', '--server.address=127.0.0.1', "--server.port=$apiPort", '--management.server.port=0',
        "--spring.datasource.url=jdbc:postgresql://127.0.0.1:$postgresPort/movies", '--spring.datasource.username=movies', '--spring.datasource.password=public-media-fixture',
        '--spring.data.redis.host=127.0.0.1', "--spring.data.redis.port=$redisPort", '--movie.identity.jwt-secret=public-smoke-fixture-signing-key-not-for-production',
        "--movie.identity.email-key=$([Convert]::ToBase64String([byte[]]::new(32)))", '--movie.identity.cookie-secure=false',
        "--movie.media.endpoint=$storageUrl", "--movie.media.upload-endpoint=$storageUrl", '--movie.media.region=us-east-1', '--movie.media.bucket=media-perf-fixture',
        '--movie.media.access-key=mediafixture', '--movie.media.secret-key=public-media-fixture-password')
    $launch = @{ FilePath = 'java'; ArgumentList = $apiArguments; PassThru = $true; RedirectStandardOutput = (Join-Path $evidence 'api.log'); RedirectStandardError = (Join-Path $evidence 'api-error.log') }
    if ($env:OS -eq 'Windows_NT') { $launch.WindowStyle = 'Hidden' }
    $apiProcess = Start-Process @launch
    $baseUrl = "http://127.0.0.1:$apiPort"
    $ready = $false
    for ($attempt = 0; $attempt -lt 180; $attempt++) {
        if ($apiProcess.HasExited) { throw 'Fixture API exited; inspect evidence logs' }
        try { $null = Invoke-RestMethod "$baseUrl/api/v1/health" -TimeoutSec 2; $ready = $true; break }
        catch { Start-Sleep -Milliseconds 500 }
    }
    if (-not $ready) { throw 'Fixture API did not become ready' }
    $movieId = '40000000-0000-0000-0000-000000000001'
    Invoke-FixtureSql "CREATE EXTENSION IF NOT EXISTS pgcrypto; INSERT INTO catalog_movies(id,title,synopsis,published) VALUES ('$movieId','Multipart fixture','Synthetic upload',false); INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES ('40000000-0000-0000-0000-000000000010','multipart@example.test','{bcrypt}' || crypt('Public-media-fixture-password42',gen_salt('bf',4)),'ADMIN',true)"
    $csrf = Invoke-RestMethod "$baseUrl/api/v1/auth/csrf" -SessionVariable fixtureSession
    $login = Invoke-RestMethod "$baseUrl/api/v1/auth/login" -Method Post -WebSession $fixtureSession -ContentType 'application/json' -Headers @{ 'X-CSRF-TOKEN' = $csrf.token } -Body '{"email":"multipart@example.test","password":"Public-media-fixture-password42"}'
    # Login rotates the CSRF cookie, so use the matching token for subsequent mutations.
    $csrf = Invoke-RestMethod "$baseUrl/api/v1/auth/csrf" -WebSession $fixtureSession
    Push-Location $repoRoot
    try {
        & postman collection run postman/collections/media-multipart --env-var "base_url=$baseUrl" --env-var "admin_access_token=$($login.accessToken)" --env-var "movie_id=$movieId" --no-report-events *> (Join-Path $evidence 'postman.log')
        if ($LASTEXITCODE -ne 0) { throw 'Saved multipart API collection failed' }
    } finally { Pop-Location }

    # Exercise real two-part storage transfer, resume, completion and ETag fencing.
    $firstBytes = [byte[]]::new(16777216); $firstBytes[0] = 1
    $lastBytes = [byte[]]@(2, 3, 4, 5)
    $hasher = [System.Security.Cryptography.SHA256]::Create()
    try { $fingerprint = ([BitConverter]::ToString($hasher.ComputeHash([byte[]]($hasher.ComputeHash($firstBytes) + $hasher.ComputeHash($lastBytes))))).Replace('-', '').ToLowerInvariant() }
    finally { $hasher.Dispose() }
    $headers = @{ Authorization = "Bearer $($login.accessToken)"; 'X-CSRF-TOKEN' = $csrf.token }
    $inputBody = @{ movieId = $movieId; bytes = 16777220; contentType = 'video/mp4'; fileName = 'roundtrip.mp4'; sourceFingerprint = $fingerprint } | ConvertTo-Json
    $grant = Invoke-RestMethod "$baseUrl/api/v1/admin/media/uploads/multipart" -Method Post -WebSession $fixtureSession -Headers $headers -ContentType 'application/json' -Body $inputBody
    Send-Part $grant.parts[0] $firstBytes
    $resumeBody = @{ sourceFingerprint = $fingerprint } | ConvertTo-Json
    $resumed = Invoke-RestMethod "$baseUrl/api/v1/admin/media/assets/$($grant.asset.id)/multipart" -Method Post -WebSession $fixtureSession -Headers $headers -ContentType 'application/json' -Body $resumeBody
    if (-not $resumed.parts[0].uploaded -or $resumed.parts[0].uploadUrl -or $resumed.parts[1].uploaded) { throw 'Resume did not preserve exactly the acknowledged part' }
    Send-Part $resumed.parts[1] $lastBytes
    $completed = Invoke-RestMethod "$baseUrl/api/v1/admin/media/assets/$($grant.asset.id)/multipart/complete" -Method Post -WebSession $fixtureSession -Headers $headers
    $repeated = Invoke-RestMethod "$baseUrl/api/v1/admin/media/assets/$($grant.asset.id)/multipart/complete" -Method Post -WebSession $fixtureSession -Headers $headers
    if ($completed.state -ne 'uploaded' -or $repeated.id -ne $completed.id -or $repeated.state -ne 'uploaded') { throw 'Completion was not durable and idempotent' }
    Write-Output 'Multipart API collection passed; real MinIO two-part upload, resume and idempotent completion passed.'
    Write-Output "Evidence: $evidence"
} finally {
    $http.Dispose()
    if ($apiProcess -and -not $apiProcess.HasExited) { Stop-Process -Id $apiProcess.Id -Force -ErrorAction SilentlyContinue }
    & docker rm -f $minioName $redisName $postgresName *> $null
    & docker network rm $networkName *> $null
}
