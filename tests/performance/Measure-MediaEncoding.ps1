param(
    [string]$Image = 'movie-platform-media-test:performance',
    [ValidateRange(2, 120)][int]$Seconds = 12,
    [ValidateRange(1, 5)][int]$Repetitions = 2
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$runId = [Guid]::NewGuid().ToString('N').Substring(0, 10)
$benchmarkRoot = Join-Path $repoRoot ".artifacts/media-performance/encoding-$runId"
New-Item -ItemType Directory -Force -Path $benchmarkRoot | Out-Null
$mount = "type=bind,source=$benchmarkRoot,target=/bench"

function Invoke-Encoder([string[]]$EncoderArguments) {
    & docker run --rm --cpus 2 --memory 1536m --network none --mount $mount --entrypoint ffmpeg $Image @EncoderArguments
    if ($LASTEXITCODE -ne 0) { throw 'FFmpeg benchmark failed' }
}

# Synthetic colour/video motion and audio; no copyrighted or deployment media.
Invoke-Encoder @('-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', "$Seconds",
    '-c:v', 'libx264', '-threads', '1', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '/bench/input.mp4')

$measurements = @()
for ($iteration = 1; $iteration -le $Repetitions; $iteration++) {
    # Alternate order to reduce systematic warm-cache/order bias.
    $threadCounts = if ($iteration % 2 -eq 0) { @(2, 1) } else { @(1, 2) }
    foreach ($codecThreads in $threadCounts) {
        $elapsed = [System.Diagnostics.Stopwatch]::StartNew()
        foreach ($height in @(360, 720, 1080)) {
            $width = [int]($height * 16 / 9)
            $bitrate = if ($height -eq 360) { 800 } elseif ($height -eq 720) { 2800 } else { 5000 }
            $relative = "threads-$codecThreads-run-$iteration/$height"
            New-Item -ItemType Directory -Force -Path (Join-Path $benchmarkRoot $relative) | Out-Null
            Invoke-Encoder @('-nostdin', '-v', 'error', '-max_alloc', '134217728', '-filter_threads', '1',
                '-protocol_whitelist', 'file', '-format_whitelist', 'mov', '-f', 'mov', '-enable_drefs', '0',
                '-threads', "$codecThreads", '-i', '/bench/input.mp4', '-map', '0:v:0', '-map', '0:a:0',
                '-sn', '-dn', '-map_metadata', '-1', '-vf', "scale=${width}:${height},setsar=1", '-r', '30',
                '-c:v', 'libx264', '-threads', "$codecThreads", '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
                '-b:v', "${bitrate}k", '-maxrate', "${bitrate}k", '-bufsize', "$($bitrate * 2)k",
                '-g', '180', '-keyint_min', '180', '-sc_threshold', '0', '-flags', '+cgop',
                '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000',
                '-f', 'hls', '-hls_time', '6', '-hls_list_size', '0', '-hls_playlist_type', 'vod',
                '-hls_flags', 'independent_segments', '-hls_segment_filename', "/bench/$relative/segment%05d.ts",
                "/bench/$relative/index.m3u8")
        }
        $elapsed.Stop()
        $measurements += [PSCustomObject]@{ iteration = $iteration; codecThreads = $codecThreads; seconds = [Math]::Round($elapsed.Elapsed.TotalSeconds, 3) }
    }
}
$measurements | Export-Csv -LiteralPath (Join-Path $benchmarkRoot 'measurements.csv') -NoTypeInformation
$version = & docker run --rm --network none --entrypoint ffmpeg $Image -version
if ($LASTEXITCODE -ne 0) { throw 'Could not inspect FFmpeg version' }
[PSCustomObject]@{ image = $Image; ffmpeg = $version[0]; sourceSeconds = $Seconds; source = 'synthetic 1920x1080 30fps with audio'; cpuLimit = 2; memoryMiB = 1536; includesContainerStartup = $true; measurements = $measurements } |
    ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $benchmarkRoot 'result.json') -Encoding UTF8
$measurements | Format-Table
Write-Output "Evidence: $benchmarkRoot"
