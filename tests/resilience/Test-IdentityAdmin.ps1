param([string]$JarPath = (Join-Path $PSScriptRoot '../../backend/target/backend-0.0.1-SNAPSHOT.jar'))

$ErrorActionPreference = 'Stop'
$project = 'movie-identity-admin-' + [Guid]::NewGuid().ToString('N').Substring(0, 10)
$reportDirectory = Join-Path $PSScriptRoot '../../.artifacts/identity-admin'
New-Item -ItemType Directory -Force $reportDirectory | Out-Null
$launcher = Join-Path $PSScriptRoot '../../scripts/New-LocalAdmin.ps1'
$testPassword = 'Test-only-' + [Guid]::NewGuid().ToString('N')
$databasePassword = [Guid]::NewGuid().ToString('N')
$savedEnvironment = @{}
$environmentNames = @('SPRING_DATASOURCE_URL', 'SPRING_DATASOURCE_USERNAME', 'SPRING_DATASOURCE_PASSWORD', 'MOVIE_ADMIN_PASSWORD')
foreach ($name in $environmentNames) { $savedEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }

# Replace only interactive input. The launcher, packaged Java process and database are real.
function Read-Host {
    param([string]$Prompt, [switch]$AsSecureString)
    if (-not $AsSecureString) { throw 'The launcher must request secure input.' }
    return ConvertTo-SecureString $testPassword -AsPlainText -Force
}

function Invoke-TestDocker {
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $result = & docker @args 2>&1
        $dockerExit = $LASTEXITCODE
    } finally { $ErrorActionPreference = $previousPreference }
    if ($dockerExit -ne 0) { throw 'Isolated admin-test Docker operation failed.' }
    return ($result | Out-String).Trim()
}

$created = $false
try {
    if (-not (Test-Path -LiteralPath $JarPath -PathType Leaf)) { throw 'Build the backend package before CLI verification.' }
    Invoke-TestDocker run --detach --name $project --memory 256m --cpus 0.5 `
        --env POSTGRES_DB=identity_test --env POSTGRES_USER=identity_test --env "POSTGRES_PASSWORD=$databasePassword" `
        --publish '127.0.0.1::5432' postgres:17-alpine | Out-Null
    $created = $true
    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        & docker exec $project pg_isready -U identity_test -d identity_test *> $null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'Isolated admin-test database was not ready.' }
    $inspect = @(Invoke-TestDocker inspect $project | ConvertFrom-Json)[0]
    $port = $inspect.NetworkSettings.Ports.'5432/tcp'[0].HostPort
    $env:SPRING_DATASOURCE_URL = "jdbc:postgresql://127.0.0.1:$port/identity_test"
    $env:SPRING_DATASOURCE_USERNAME = 'identity_test'
    $env:SPRING_DATASOURCE_PASSWORD = $databasePassword
    $env:MOVIE_ADMIN_PASSWORD = 'restore-this-sentinel'

    $firstOutput = @(& $launcher -Email 'admin@example.com' -JarPath $JarPath 2>&1) | Out-String
    if ($LASTEXITCODE -ne 0 -or -not $firstOutput.Contains('Administrator created.')) {
        throw 'Packaged administrator creation failed.'
    }
    if ($env:MOVIE_ADMIN_PASSWORD -ne 'restore-this-sentinel') { throw 'Launcher did not restore the parent environment.' }
    $row = Invoke-TestDocker exec $project psql -U identity_test -d identity_test -tAc `
        "SELECT role || ':' || email_verified::text || ':' || (SELECT count(*) FROM identity_profiles)::text FROM identity_accounts"
    if ($row -ne 'ADMIN:false:1') { throw 'Packaged administrator state did not match the contract.' }

    $secondOutput = @(& $launcher -Email 'ADMIN@example.com' -JarPath $JarPath 2>&1) | Out-String
    if ($LASTEXITCODE -eq 0 -or -not $secondOutput.Contains('Administrator provisioning failed.')) {
        throw 'Duplicate administrator provisioning must fail.'
    }
    if (($firstOutput + $secondOutput).Contains($testPassword)) { throw 'Administrator output exposed its password.' }
    $counts = Invoke-TestDocker exec $project psql -U identity_test -d identity_test -tAc `
        'SELECT (SELECT count(*) FROM identity_accounts)::text || '':'' || (SELECT count(*) FROM identity_profiles)::text || '':'' || (SELECT count(*) FROM identity_audit_log)::text'
    if ($counts -ne '1:1:1') { throw 'Repeated provisioning changed account/profile/audit cardinality.' }
    [pscustomobject]@{ packagedLauncher = 'passed'; duplicateRejected = $true; unverifiedAdmin = $true;
        oneProfile = $true; parentEnvironmentRestored = $true; passwordAbsentFromOutput = $true } |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $reportDirectory 'result.json')
    Write-Host 'PASS: packaged admin CLI, duplicate refusal, unverified state, private input and environment restoration'
} finally {
    foreach ($name in $environmentNames) {
        [Environment]::SetEnvironmentVariable($name, $savedEnvironment[$name], 'Process')
    }
    if ($created) { & docker rm --force --volumes $project *> $null }
}
