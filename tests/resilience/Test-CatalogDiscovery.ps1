param(
    [string]$Jar = 'backend/target/backend-0.0.1-SNAPSHOT.jar',
    [string]$AdditionalCollection = ''
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$jarPath = (Resolve-Path (Join-Path $repo $Jar)).Path
$evidence = Join-Path $repo '.artifacts/catalog-search-browse'
New-Item -ItemType Directory -Force -Path $evidence | Out-Null
$suffix = [Guid]::NewGuid().ToString('N').Substring(0, 10)
$postgresName = "catalog-smoke-pg-$suffix"
$redisName = "catalog-smoke-redis-$suffix"
$apiProcess = $null
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$listener.Start()
$apiPort = $listener.LocalEndpoint.Port
$listener.Stop()

function Invoke-Sql([string]$Sql) {
    & docker exec $postgresName psql -v ON_ERROR_STOP=1 -U movies -d movies -c $Sql | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Fixture SQL failed' }
}

try {
    # Disposable local fixtures; these are public test credentials, not deployment secrets.
    & docker run --rm -d --name $postgresName -e POSTGRES_DB=movies -e POSTGRES_USER=movies -e POSTGRES_PASSWORD=public-smoke-fixture -p '127.0.0.1::5432' postgres:17-alpine | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not start fixture PostgreSQL' }
    & docker run --rm -d --name $redisName -p '127.0.0.1::6379' redis:7-alpine | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not start fixture Redis' }
    $postgresPort = ((& docker port $postgresName 5432) -split ':')[-1].Trim()
    $redisPort = ((& docker port $redisName 6379) -split ':')[-1].Trim()
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        & docker exec $postgresName pg_isready -U movies -d movies *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Milliseconds 500
    }
    if (-not $ready) { throw 'PostgreSQL did not become ready' }
    $arguments = @('-Xmx512m', '-jar', "`"$jarPath`"", '--spring.profiles.active=api', '--server.address=127.0.0.1', "--server.port=$apiPort", '--management.server.port=0',
        "--spring.datasource.url=jdbc:postgresql://127.0.0.1:$postgresPort/movies", '--spring.datasource.username=movies', '--spring.datasource.password=public-smoke-fixture',
        '--spring.data.redis.host=127.0.0.1', "--spring.data.redis.port=$redisPort", '--movie.identity.jwt-secret=public-smoke-fixture-signing-key-not-for-production',
        "--movie.identity.email-key=$([Convert]::ToBase64String([byte[]]::new(32)))", '--movie.identity.cookie-secure=false')
    if ($AdditionalCollection -eq 'postman/collections/playback-sessions') {
        $arguments += @('--movie.media.delivery-signing-key=public-fixture-delivery-signing-key-0001', '--movie.media.edge-secret=public-fixture-delivery-edge-key-0000001')
    }
    $launchOptions = @{
        FilePath = 'java'; ArgumentList = $arguments; PassThru = $true
        RedirectStandardOutput = (Join-Path $evidence 'api.log')
        RedirectStandardError = (Join-Path $evidence 'api-error.log')
    }
    if ($env:OS -eq 'Windows_NT') { $launchOptions.WindowStyle = 'Hidden' }
    $apiProcess = Start-Process @launchOptions
    $baseUrl = "http://127.0.0.1:$apiPort"
    $ready = $false
    for ($i = 0; $i -lt 120; $i++) {
        if ($apiProcess.HasExited) { throw 'Fixture API exited; inspect .artifacts/catalog-search-browse/api.log and api-error.log' }
        try {
            $null = Invoke-RestMethod "$baseUrl/api/v1/health" -TimeoutSec 2
            $ready = $true; break
        } catch { Start-Sleep -Milliseconds 500 }
    }
    if (-not $ready) { throw 'Fixture API did not become ready' }
    Invoke-Sql "INSERT INTO catalog_movies(id,title,synopsis,published) VALUES ('40000000-0000-0000-0000-000000000001','Interstellar','A voyage through distant galaxies',true),('40000000-0000-0000-0000-000000000002','Intersteller draft','Private draft',false)"
    Push-Location $repo
    try {
        & postman collection run postman/collections/catalog-search-browse --env-var "base_url=$baseUrl" --no-report-events *> (Join-Path $evidence 'postman.log')
        if ($LASTEXITCODE -ne 0) { throw 'Saved Catalog collection failed' }
        if ($AdditionalCollection) {
            if ($AdditionalCollection -eq 'postman/collections/playback-sessions') {
                # Public local fixture only. Synthetic ready metadata verifies authorization, not decoding.
                Invoke-Sql "CREATE EXTENSION IF NOT EXISTS pgcrypto; INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES ('40000000-0000-0000-0000-000000000030','playback-fixture@example.test','{bcrypt}' || crypt('Public-media-fixture-password42',gen_salt('bf',4)),'VIEWER',true); INSERT INTO identity_profiles(id,account_id,slot,name) VALUES ('40000000-0000-0000-0000-000000000031','40000000-0000-0000-0000-000000000030',1,'Viewer'); INSERT INTO billing_accounts(account_id,checkout_id,checkout_expires_at,status,period_end) VALUES ('40000000-0000-0000-0000-000000000030','40000000-0000-0000-0000-000000000034',CURRENT_TIMESTAMP+INTERVAL '1 hour','active',CURRENT_TIMESTAMP+INTERVAL '1 day'); INSERT INTO media_assets(id,movie_id,created_by,state,expected_bytes,content_type,object_key,verified_etag,uploaded_at,playable,manifest_key) VALUES ('40000000-0000-0000-0000-000000000032','40000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000030','ready',4,'video/mp4','originals/playback-fixture.mp4','fixture',CURRENT_TIMESTAMP,true,'hls/40000000-0000-0000-0000-000000000032/40000000-0000-0000-0000-000000000033/master.m3u8')"
            }
            $heldLease = $null
            if ($AdditionalCollection -eq 'postman/collections/catalog-resilience') {
                $revision = (& docker exec $postgresName psql -Atq -v ON_ERROR_STOP=1 -U movies -d movies -c 'SELECT revision FROM catalog_cache_state WHERE id=1').Trim()
                if ($LASTEXITCODE -ne 0 -or $revision -notmatch '^\d+$') { throw 'Could not read fixture revision' }
                $sha = [System.Security.Cryptography.SHA256]::Create()
                try {
                    $bytes = [System.Text.Encoding]::UTF8.GetBytes('com.movieplatform.catalog.internal.CatalogMovie:movie:40000000-0000-0000-0000-000000000001')
                    $digest = ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '').ToLowerInvariant()
                } finally { $sha.Dispose() }
                $cacheKey = "movie:catalog:v1:${revision}:$digest"
                $heldLease = "${cacheKey}:fill"
                & docker exec $redisName redis-cli DEL $cacheKey | Out-Null
                if ($LASTEXITCODE -ne 0) { throw 'Could not remove fixture cached value' }
                & docker exec $redisName redis-cli SET $heldLease catalog-resilience-fixture PX 60000 | Out-Null
                if ($LASTEXITCODE -ne 0) { throw 'Could not hold fixture lease' }
            }
            try {
                & postman collection run $AdditionalCollection --env-var "base_url=$baseUrl" --no-report-events *> (Join-Path $evidence 'postman-additional.log')
                if ($LASTEXITCODE -ne 0) { throw 'Additional saved collection failed' }
            } finally {
                if ($heldLease) {
                    & docker exec $redisName redis-cli DEL $heldLease | Out-Null
                    if ($LASTEXITCODE -ne 0) { throw 'Could not release fixture lease' }
                }
            }
        }
        if ($AdditionalCollection -eq 'postman/collections/media-upload') {
            # Disposable test-only administrator, consistent with backend integration fixtures.
            # Tokens/passwords stay in memory; no deployment account is created.
            Invoke-Sql "CREATE EXTENSION IF NOT EXISTS pgcrypto; INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES ('40000000-0000-0000-0000-000000000010','media-fixture@example.com','{bcrypt}' || crypt('Public-media-fixture-password42',gen_salt('bf',4)),'ADMIN',true); INSERT INTO identity_profiles(id,account_id,slot,name) VALUES ('40000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000010',1,'Fixture')"
            $csrf = Invoke-RestMethod "$baseUrl/api/v1/auth/csrf" -SessionVariable fixtureSession
            $login = Invoke-RestMethod "$baseUrl/api/v1/auth/login" -Method Post -WebSession $fixtureSession -ContentType 'application/json' -Headers @{ 'X-CSRF-TOKEN' = $csrf.token } -Body '{"email":"media-fixture@example.com","password":"Public-media-fixture-password42"}'
            & postman collection run postman/collections/media-upload-admin --env-var "base_url=$baseUrl" --env-var "admin_access_token=$($login.accessToken)" --no-report-events *> (Join-Path $evidence 'postman-media-admin.log')
            if ($LASTEXITCODE -ne 0) { throw 'Authenticated Media validation collection failed' }
            # Synthetic ready metadata tests HTTP idempotence only; actual HLS is verified by FFmpeg tests.
            $mediaAsset = '40000000-0000-0000-0000-000000000020'
            Invoke-Sql "INSERT INTO media_assets(id,movie_id,created_by,state,expected_bytes,content_type,object_key,verified_etag,uploaded_at,playable,manifest_key) VALUES ('$mediaAsset','40000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000010','ready',4,'video/mp4','originals/fixture.mp4','fixture-etag',CURRENT_TIMESTAMP,true,'hls/fixture/master.m3u8')"
            & postman collection run postman/collections/media-processing-admin --env-var "base_url=$baseUrl" --env-var "admin_access_token=$($login.accessToken)" --env-var "media_asset_id=$mediaAsset" --no-report-events *> (Join-Path $evidence 'postman-media-processing.log')
            if ($LASTEXITCODE -ne 0) { throw 'Completed-upload idempotence collection failed' }
            $login = $null
        }
    } finally { Pop-Location }
    $page = Invoke-RestMethod "$baseUrl/api/v1/search?q=intersteller"
    if ($page.items.Count -ne 1 -or $page.items[0].title -ne 'Interstellar') { throw 'Typo search or draft filtering failed' }
    Invoke-Sql "UPDATE catalog_movies SET title='Arrival' WHERE id='40000000-0000-0000-0000-000000000001'"
    if ((Invoke-RestMethod "$baseUrl/api/v1/search?q=intersteller").items.Count -ne 0) { throw 'Old cached search survived rename' }
    if ((Invoke-RestMethod "$baseUrl/api/v1/search?q=Arrival").items.Count -ne 1) { throw 'Rename was not searchable immediately' }
    $null = Invoke-RestMethod "$baseUrl/api/v1/movies/40000000-0000-0000-0000-000000000001"
    Invoke-Sql "UPDATE catalog_movies SET published=false WHERE id='40000000-0000-0000-0000-000000000001'"
    try {
        $null = Invoke-RestMethod "$baseUrl/api/v1/movies/40000000-0000-0000-0000-000000000001"
        throw 'Unpublished cached movie remained visible'
    } catch {
        if (-not $_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 404) { throw }
    }
    & docker pause $redisName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not pause fixture Redis' }
    Invoke-Sql "UPDATE catalog_movies SET title='Recovered', published=true WHERE id='40000000-0000-0000-0000-000000000001'"
    if ((Invoke-RestMethod "$baseUrl/api/v1/movies/40000000-0000-0000-0000-000000000001" -TimeoutSec 10).title -ne 'Recovered') { throw 'Redis outage did not fall back to PostgreSQL' }
    & docker unpause $redisName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not restore fixture Redis' }
    if ((Invoke-RestMethod "$baseUrl/api/v1/movies/40000000-0000-0000-0000-000000000001" -TimeoutSec 10).title -ne 'Recovered') { throw 'Redis recovery restored stale data' }
    "PASS: four saved Catalog requests; additional collection: $AdditionalCollection; authenticated Media invalid-input checks when Media is selected; typo/draft filtering; immediate rename search; cached detail unpublish; real Redis outage and recovery. Direct packaged API with disposable PostgreSQL/Redis, no proxy or TMDB." |
        Tee-Object -FilePath (Join-Path $evidence 'summary.txt')
} finally {
    if ($apiProcess) {
        # Oracle's Windows PATH launcher can spawn a child JVM; stop the owned process tree.
        $runningApi = Get-Process -Id $apiProcess.Id -ErrorAction SilentlyContinue
        if ($runningApi) {
            if ($env:OS -eq 'Windows_NT') {
                & taskkill /PID $runningApi.Id /T /F *> $null
                if ($LASTEXITCODE -ne 0) { throw 'Could not stop the fixture API process tree' }
            } else { Stop-Process -InputObject $runningApi -Force }
            $runningApi.WaitForExit()
        }
    }
    & docker rm -f $postgresName $redisName *> $null
}
