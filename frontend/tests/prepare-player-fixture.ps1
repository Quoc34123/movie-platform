param([string]$WorkerContainer = 'feature-project-setup-worker-1')
$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$fixtureDirectory = Join-Path $repositoryRoot '.artifacts/player-hls'
New-Item -ItemType Directory -Force $fixtureDirectory | Out-Null
# Synthetic colour bars + sine wave, isolated from the application's media store.
docker exec $WorkerContainer mkdir -p /tmp/movie-player-test
if ($LASTEXITCODE -ne 0) { throw 'Could not prepare the temporary fixture directory.' }
docker exec $WorkerContainer ffmpeg -hide_banner -loglevel error -y -f lavfi -i testsrc2=size=960x540:rate=24 -f lavfi -i sine=frequency=440:sample_rate=48000 -t 40 -c:v libx264 -preset ultrafast -crf 28 -g 48 -keyint_min 48 -sc_threshold 0 -c:a aac -b:a 96k -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_filename /tmp/movie-player-test/segment%02d.ts /tmp/movie-player-test/video.m3u8
if ($LASTEXITCODE -ne 0) { throw 'Could not encode the HLS fixture.' }
docker exec $WorkerContainer ffmpeg -hide_banner -loglevel error -y -i /tmp/movie-player-test/video.m3u8 -t 40 -vf scale=480:270 -c:v libx264 -preset ultrafast -crf 30 -g 48 -keyint_min 48 -sc_threshold 0 -c:a aac -b:a 64k -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_filename /tmp/movie-player-test/low%02d.ts /tmp/movie-player-test/low.m3u8
if ($LASTEXITCODE -ne 0) { throw 'Could not encode the lower-quality rendition.' }
# Base64 preserves binary data across Windows PowerShell's native command pipe.
$encodedArchive = docker exec $WorkerContainer sh -c 'tar -czf - -C /tmp/movie-player-test . | base64'
if ($LASTEXITCODE -ne 0) { throw 'Could not export the generated fixture.' }
$archivePath = Join-Path $repositoryRoot '.artifacts/player-hls.tar.gz'
[IO.File]::WriteAllBytes($archivePath, [Convert]::FromBase64String(($encodedArchive -join '')))
tar -xzf $archivePath -C $fixtureDirectory
if ($LASTEXITCODE -ne 0) { throw 'Could not extract the generated fixture.' }
Write-Output "Prepared real HLS browser-test media in $fixtureDirectory"
