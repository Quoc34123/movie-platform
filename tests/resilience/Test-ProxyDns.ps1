# Runs on Windows or PowerShell 7 on Linux. Uses only temporary, uniquely named Docker resources.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$suffix = [Guid]::NewGuid().ToString('N').Substring(0, 8)
$network = "movie-dns-$suffix"
$apiNames = @("movie-dns-api1-$suffix", "movie-dns-api2-$suffix")
$holders = @("movie-dns-hold1-$suffix", "movie-dns-hold2-$suffix")
$proxy = "movie-dns-proxy-$suffix"
$configPath = (Resolve-Path (Join-Path $PSScriptRoot '../../infrastructure/nginx/default.conf')).Path

function Invoke-Docker {
    $ErrorActionPreference = 'Continue'
    $output = & docker @args
    if ($LASTEXITCODE -ne 0) { throw "Docker command failed: $($args[0])" }
    return $output
}

function Test-Proxy {
    $ErrorActionPreference = 'Continue'
    & docker exec $proxy wget -q -T 2 -O /dev/null http://127.0.0.1:8080/api/v1/health 2>$null
    return $LASTEXITCODE -eq 0
}

try {
    $subnet = "198.19.$(Get-Random -Minimum 1 -Maximum 254).0/24"
    Invoke-Docker network create --subnet $subnet $network | Out-Null
    for ($index = 0; $index -lt 2; $index++) {
        Invoke-Docker run -d --name $apiNames[$index] --network $network --network-alias "api-$($index + 1)" busybox:1.37 sh -c 'mkdir -p /www/api/v1; printf UP > /www/api/v1/health; exec httpd -f -p 8080 -h /www' | Out-Null
    }
    Invoke-Docker run -d --name $proxy --network $network --mount "type=bind,source=$configPath,target=/etc/nginx/conf.d/default.conf,readonly" nginx/nginx-unprivileged:1.30.8-alpine3.24 | Out-Null
    $ready = $false
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        if (Test-Proxy) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'Proxy could not reach the initial API addresses' }

    for ($index = 0; $index -lt 2; $index++) {
        $oldIp = (Invoke-Docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' $apiNames[$index]).Trim()
        Invoke-Docker network disconnect $network $apiNames[$index]
        # Occupy the old address so reconnecting must allocate a different one.
        Invoke-Docker run -d --name $holders[$index] --network $network --ip $oldIp alpine:latest sleep 120 | Out-Null
        Invoke-Docker network connect --alias "api-$($index + 1)" $network $apiNames[$index]
        $newIp = (Invoke-Docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' $apiNames[$index]).Trim()
        if ($oldIp -eq $newIp) { throw 'Test did not change the API address' }
    }

    $recovered = $false
    for ($attempt = 0; $attempt -lt 25; $attempt++) {
        if (Test-Proxy) { $recovered = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $recovered) { throw 'Proxy did not recover after both API addresses changed' }
    Write-Output 'PASS: proxy recovered after both API addresses changed, without restarting Nginx.'
} finally {
    $ErrorActionPreference = 'Continue'
    & docker rm -f $proxy @apiNames @holders 2>$null | Out-Null
    & docker network rm $network 2>$null | Out-Null
}
