param(
    [switch]$IncludeImages,
    [string]$BackendImage = 'movie-platform-backend:ci',
    [string]$FrontendImage = 'movie-platform-web:ci',
    [string]$WorkerImage = '',
    [string]$OutputDirectory = '.artifacts/security'
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
function Invoke-Scanner {
    $Arguments = $args
    $ErrorActionPreference = 'Continue'
    & docker @Arguments 2>&1 | ForEach-Object { $_.ToString() }
    $script:scanExitCode = $LASTEXITCODE
}
Push-Location $repoRoot
try {
    New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
    $reports = (Resolve-Path $OutputDirectory).Path
    # Digests verified from upstream release images on 2026-12-04; review changes explicitly.
    $gitleaks = 'zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f'
    $trivy = 'aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36'
    $sourceMount = "type=bind,source=$repoRoot,target=/repo,readonly"
    $reportMount = "type=bind,source=$reports,target=/reports"
    $failed = [System.Collections.Generic.List[string]]::new()

    Write-Host 'Scanning source files for secrets (redacted report)'
    Invoke-Scanner run --rm --mount $sourceMount --mount $reportMount $gitleaks dir /repo `
        --config /repo/.gitleaks.toml --redact --report-format json --report-path /reports/secrets.json
    if ($script:scanExitCode -ne 0) { $failed.Add('secret scan') }

    $trivyDocker = @('run', '--rm', '--mount', $sourceMount, '--mount', $reportMount,
        '--mount', 'type=volume,source=movie-platform-trivy-cache,target=/cache',
        '--env', 'GOMAXPROCS=2', $trivy, '--cache-dir', '/cache')
    # Scan npm's resolved lock; Java's actual packaged dependencies are scanned in the backend image.
    # Resolving a bare pom here repeats remote BOM downloads and may hit Maven Central throttling.
    $fsOptions = @('--scanners', 'vuln', '--no-progress', '--timeout', '20m', '--include-dev-deps',
        '--skip-dirs', '/repo/frontend/node_modules',
        '--skip-dirs', '/repo/frontend/dist')
    Write-Host 'Recording frontend lockfile findings, then gating fixed HIGH/CRITICAL vulnerabilities'
    Invoke-Scanner @trivyDocker fs @fsOptions --format json --output /reports/frontend-dependencies.json /repo/frontend
    if ($script:scanExitCode -ne 0) { $failed.Add('dependency report') }
    Invoke-Scanner @trivyDocker fs @fsOptions --severity 'HIGH,CRITICAL' --ignore-unfixed --exit-code 1 `
        --format table --output /reports/frontend-dependencies-gate.txt /repo/frontend
    if ($script:scanExitCode -ne 0) { $failed.Add('dependency gate') }

    if ($IncludeImages) {
        $targets = @(@{Name='backend'; Image=$BackendImage}, @{Name='frontend'; Image=$FrontendImage})
        if ($WorkerImage) { $targets += @{Name='worker'; Image=$WorkerImage} }
        foreach ($target in $targets) {
            $imageDocker = @('run', '--rm', '--mount', $reportMount,
                '--mount', 'type=bind,source=/var/run/docker.sock,target=/var/run/docker.sock,readonly',
                '--mount', 'type=volume,source=movie-platform-trivy-cache,target=/cache',
                '--env', 'GOMAXPROCS=2', $trivy, '--cache-dir', '/cache')
            Write-Host "Scanning $($target.Name) runtime image"
            Invoke-Scanner @imageDocker image --no-progress --timeout 20m --image-src docker --scanners vuln --format json `
                --output "/reports/$($target.Name)-image.json" $target.Image
            if ($script:scanExitCode -ne 0) { $failed.Add("$($target.Name) image report") }
            Invoke-Scanner @imageDocker image --no-progress --timeout 20m --image-src docker --scanners vuln --severity 'HIGH,CRITICAL' `
                --ignore-unfixed --exit-code 1 --format table `
                --output "/reports/$($target.Name)-image-gate.txt" $target.Image
            if ($script:scanExitCode -ne 0) { $failed.Add("$($target.Name) image gate") }
        }
    }
    if ($failed.Count -gt 0) {
        throw "Security checks failed: $($failed -join ', '). See $reports"
    }
    Write-Host 'PASS: selected scanners completed and all security gates passed'
} finally {
    Pop-Location
}
