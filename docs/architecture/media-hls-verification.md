# Private HLS processing

Operational update (2026-12-22): [video performance verification](media-performance-verification.md) documents the current bounded parallel HLS uploads, configurable codec threads, larger output/workspace limits and stage timings. The limits and sequential-upload description below record the original implementation.

Operational update (2026-12-29): the fixed twenty-minute encoder deadline has been replaced by one configurable processing budget covering source download, all sequential renditions and HLS upload. `MOVIE_MEDIA_PROCESSING_TIMEOUT` defaults to `PT6H`; both database leases are derived from the same setting with fifteen minutes of grace. See the [worker guide](../../worker/README.md) for configuration and crash recovery implications. The time limits and lease below describe the original implementation.

Targeted verification for this change: the worker regression failed against the old implementation with a twenty-minute deadline, then passed with a shared configurable budget across all renditions. Six focused suites executed 31 passing cases and one existing opt-in skip, including real PostgreSQL lease fencing, retries and cleanup. Eight real FFmpeg tests passed, including a silent synthetic 65-minute source with complete playlist duration and a decodable final segment. The duration fixture uses a tiny frame size to keep verification fast; it does not establish full HD movie throughput or verify a particular user file. The worker image was rebuilt for the local Compose stack. No HTTP request or response contract changed.

Date: 2026-12-05. This continues Phase 05 from verified uploads to internally playable HLS. It adds no viewer download route, entitlement check, playback session or public origin. Billing and the upload UI remain future work.

## Processing and recovery

The worker polls uploaded assets on its own single-thread scheduler, separate from durable email/TMDB jobs and upload cleanup. Media V10 stores claim tokens, attempt counts, leases, output garbage and workspace cleanup. Each attempt has a unique private prefix `hls/<asset>/<token>/`. Source download uses the verified ETag and exact length. H.264/AAC renditions use six-second closed GOP/VOD segments; heights 360/720/1080 are selected without increasing source height, with a smaller rendition for small inputs. Rotation and sample aspect ratio are normalized. Silent inputs need no audio track.

Every output is uploaded before a fenced database transaction publishes both `ready` and the playable manifest pointer. A stale attempt cannot replace a newer attempt. The Media root facade returns only ready/playable assets; authorized viewer delivery must be implemented separately. Catalog publication is unchanged. Upload completion remains idempotent in uploaded/processing/ready/failed states, returning current metadata without storage keys.

There are at most three attempts, a one-minute retry delay and a 45-minute lease. Probe-confirmed invalid media and metadata/size limits fail permanently. Encoding exits and filesystem I/O failures retry, so ambiguous encoding errors can consume all three attempts. Storage/start/deadline failures retry; worker crashes recover after lease expiry. Failed/expired prefixes become durable garbage, claimed two at a time with five-minute cleanup leases. Cleanup deletes only that attempt's prefix and UUID workspace, then reconciles daily to catch late writes. Published prefixes are retained. A separate durable marker also recovers local workspace left by a crash immediately after publication. Originals remain retained. Failed assets require a new upload; there is no manual retry endpoint.

## Resource bounds and operation

The worker image installs FFmpeg and runs as `movie`, with a read-only root filesystem. API images retain the runtime without FFmpeg. Compose gives the worker two CPUs, 1536 MiB memory, a JVM maximum of 40% container memory and a writable `media_work` volume at `/media-work`. FFmpeg encodes renditions sequentially with one codec/filter thread. It uses argument arrays, a forced MP4/MOV input format, local file protocol only and disabled external data references.

Limits are 1 GiB input, two-hour declared media duration, 3840x2160 pixel count, display aspect ratio 0.1 through 10, 4 GiB output, 2048 output files, 5 GiB per-attempt workspace and 64 KiB each for subprocess stdout/stderr. Subprocess monitoring checks every 200 ms, so disk use can overshoot briefly; the named volume has no filesystem quota. Overall deadline is 30 minutes and the FFprobe/FFmpeg budget is at most 20 minutes. Container memory exhaustion can kill the worker; durable leases recover its work. Large, complex or long inputs can hit output/file/time limits before the duration limit. These limits are an initial local operating envelope, not measured production capacity.

Use `docker compose up -d --build --wait` and initialize the private bucket as described in [upload verification](media-upload-verification.md). Successful upload completion makes an asset eligible automatically; no extra endpoint is needed. Inspect admin asset state, `media_assets`, `media_processing_attempts` and worker logs. Host workers need FFmpeg/FFprobe on PATH and `movie.media.workspace` set to a writable directory. Do not share the workspace volume between deployments using different databases. Worker storage credentials need source reads, private output writes/list/deletes and existing abandoned-source cleanup permissions. Keep public bucket/custom domains disabled.

Garbage tombstones and retained originals consume storage; daily cleanup adds LIST/DELETE requests. Retention/lifecycle tuning, rollout/backups and production performance measurement remain operational follow-up work.

## Reproduce

Final host verification: `clean verify` passed 32 suites, 150 discovered cases, zero failures/errors, with eight opt-in native/E2E cases skipped by that host command (142 executed). The non-root native image separately passed all seven FFmpeg tests with zero failures/errors/skips. Frontend passed 17 tests, lint and production build. OpenAPI syntax, saved collection lint and Compose configuration validation passed. The rebuilt packaged-worker E2E passed (one case), and all 12 saved requests passed against the packaged API, including three ready completion/inspection checks and real Redis pause/recovery.

```powershell
docker build --target worker -t movie-platform-worker:local backend
docker build --target media-test -t movie-platform-media-test:local backend
cd backend
$env:MOVIE_HLS_E2E='true'
try { .\mvnw.cmd -B '-Dtest=MediaHlsEndToEndTests' test }
finally { Remove-Item Env:MOVIE_HLS_E2E }
.\mvnw.cmd -B '-DargLine=-Xmx1024m' clean verify
cd ..
.\tests\resilience\Test-CatalogDiscovery.ps1 -AdditionalCollection postman/collections/media-upload
postman collection lint postman/collections/media-processing-admin -f warning
postman spec lint backend/src/main/resources/static/api/v1/openapi.json --issueType=syntax --no-report-events
```

Run these checks sequentially on an 8 GiB development machine. The native test image caps Maven/test JVM heaps at 256/384 MiB; final host verification uses a 256 MiB Maven heap and a 1024 MiB test heap. Default host Maven skips the opt-in native FFmpeg and packaged-worker tests; the commands above and CI execute them explicitly. The native tests generate lawful synthetic video and check audio/silent input, adaptive renditions, rotation, corrupt/playlist rejection, actual deadline termination and a sparse-file quota. State/orchestration tests exercise competing claims, stale publication, retries/exhaustion, partial storage failure and crash cleanup. Real MinIO tests check conditional source reads, exact length, private output writes and isolated prefix deletion.

The packaged-worker test starts its own PostgreSQL/Redis/MinIO, uses the actual non-root worker image with CPU/memory/read-only restrictions, synthesizes a source, waits for ready/playable publication, reads private HLS, decodes a segment and confirms unsigned origin read returns 403. It removes its own containers/network. The saved HTTP collection uses synthetic ready metadata solely to prove completion idempotence and private inspection, not as evidence that transcoding succeeded. Console evidence stays in ignored local logs/artifacts; no Postman cloud publication is claimed. Organization consumer discovery was unavailable with the installed CLI.

Live R2, deployed browser CORS/HTTPS, edge authorization, actual playback and representative full-length movie performance have not been verified. Primary implementation references: [HLS muxer](https://ffmpeg.org/ffmpeg-formats.html#hls-2), [protocol controls](https://ffmpeg.org/ffmpeg-protocols.html), [rotation and encoding options](https://ffmpeg.org/ffmpeg.html).

## Review and decisions

One fresh branch review found three Important issues, each reproduced before the fix: publication blocked across lease expiry could expose garbage; a concurrent completion could return 409 after worker advancement; operational subprocess/filesystem failures were incorrectly permanent. The fix locks the asset and checks wall-clock leases plus the active attempt inside one publication transaction, shares completed-state acceptance at both completion checks, and retries operational failures. Six regression cases cover these findings.

Two minor findings remain deferred: failed/crashed local workspace cleanup waits for successful remote S3 deletion, so an outage can temporarily retain disk files; the hostile-input fixture rejects a disguised playlist but does not yet construct a valid MOV with external data references. Explicit MOV/file/dref restrictions remain enabled. Codec vulnerability discovery/fuzzing and exhaustive hostile-file testing are outside this functional slice.

Implementation decisions: use a dedicated Media lane so transcodes cannot occupy the email job scheduler (cost: an additional durable claim/cleanup subsystem); retain daily garbage reconciliation to catch late writes (cost: tombstones and storage LIST/DELETE requests); retry ambiguous encoder exits rather than labeling them invalid immediately (cost: up to three attempts on some broken inputs). Deployment topology, filesystem quotas, retention, backups and disaster recovery remain deployment work. These limits accompany the excluded R2/throughput/browser/viewer scope above; this slice does not establish those guarantees.
