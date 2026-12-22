# Video upload and processing performance

Date: 2026-12-22. Design: [media performance](../superpowers/specs/2026-12-22-media-performance-design.md).

## Runtime behavior

Sources still travel directly from the browser to private S3-compatible storage. Sources below 64 MiB use the compatible single PUT route; larger sources use 16 MiB multipart pieces, with at most three browser requests at once. Failed transient part requests are retried at most three total attempts. Uploaded pieces are discovered from storage when resuming, rather than inferred from browser progress. Cancellation stops transfer while retaining the session for resume. Reopen a pending multipart source in the library, choose Resume upload and reselect the original file.

Multipart create and refresh require a sourceFingerprint: SHA-256 each 16 MiB source slice in sequence, concatenate the raw 32-byte digests, then SHA-256 that small byte array. Only one source slice is read at once. The server persists the supplied fingerprint and checks it on refresh, preventing accidental mixtures of different same-name/same-size files. This is a resume identifier supplied by an authenticated administrator, not independent server validation of the complete source content. Browser Web Crypto requires HTTPS or a trusted localhost context. No signed URLs or local file handles are saved in browser persistence.

The multipart session lasts two hours and part URLs last thirty minutes. Single PUT URL and asset expiry both last sixty minutes. Changing the default does not revive already-expired sessions. Source bounds remain MP4 only, 1 GiB, at most two declared hours and 3840x2160 source pixels. Accepted duration is not a guarantee that the twenty-minute encoder budget can finish a given source.

The worker uploads segments concurrently, awaits them, uploads rendition playlists, awaits them, then uploads master.m3u8 and publishes the database pointer. On failure it drains outstanding synchronous requests before deleting local files. Existing per-attempt prefixes, database claims and stale-writer fencing remain in use. Storage retry recovery checks content identity, not only length, before accepting an already-present HLS output.

Worker codec threads default to two. Renditions remain sequential to bound native memory usage. Output limits are 4096 files / 10 GiB; workspace limits are 4100 files / 11 GiB. Full quota traversal runs once per second during subprocess execution, with deadline checks every 200 ms and final quota checks. Allow sufficient disk space per simultaneous attempt; the named Docker volume still has no filesystem quota and bounds can briefly overshoot between checks. A full two-hour source can now fit the segment count, but complex inputs can still hit time, byte or memory bounds.

## Configuration and capacity

| Environment variable | Default | Supported range | Purpose |
|---|---:|---|---|
| MOVIE_MEDIA_HLS_UPLOAD_CONCURRENCY | 4 | 1..8 | Maximum simultaneous output writes per processing attempt |
| MOVIE_MEDIA_CODEC_THREADS | 2 | 1..8 | Codec threads per sequential FFmpeg rendition |

Compose forwards these settings into the worker. Start at the defaults on the existing two-CPU, 1536 MiB worker. Increasing worker replicas reduces queue wait only when the host has additional CPU, RAM, disk and network capacity. Keep one active video per worker at this resource envelope. Multiple workers already use FOR UPDATE SKIP LOCKED and unique attempt workspaces; do not run unrelated databases against the same workspace volume.

Stage timing meter `movie.media.processing.stage` uses only fixed `stage` labels: queue_wait, download, encode, upload, total. Safe logs include durations. Queue wait starts at the later of source confirmation and retry eligibility. The current worker has no HTTP server, so the in-process registry is not directly scraped by the existing API Prometheus targets; use stage logs for this deployment, or explicitly configure a supported metrics export before relying on worker dashboards. Timings do not include browser transfer; the UI reports acknowledged source bytes separately.

## Storage rollout requirements

- Keep the bucket private. Browser CORS must allow the exact deployed frontend origins and PUT with the signed headers used by the grant. Multipart listing/completion stays on the API, so the browser does not need to read part ETag headers.
- The API needs CreateMultipartUpload, UploadPart signing, ListParts, CompleteMultipartUpload and AbortMultipartUpload permissions in addition to existing source metadata operations. S3 expresses several of these through existing object read/write IAM actions; check the provider policy rather than copying operation names into an IAM policy.
- Retain provider-side expiration as a backstop for crashes between provider session creation and database persistence. App cleanup aborts durable expired/deleted sessions. Verify the provider's supported lifecycle or native cleanup settings.
- R2 currently defaults to aborting incomplete uploads after seven days ([provider documentation](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)). Preserve that rule or use an equivalent policy. App cleanup cannot discover a provider upload whose create response or database insert was lost; its parts remain until provider cleanup. A one-day S3/R2 example is in `infrastructure/docker/media-multipart-lifecycle.json`; merge it with existing bucket policies rather than replacing unrelated rules.
- This MinIO release rejects the S3 AbortIncompleteMultipartUpload rule. It instead provides a [native stale-upload sweep](https://docs.min.io/aistor/administration/object-lifecycle-management/lifecycle-rule-patterns/). Local Compose and the isolated harness explicitly set `MINIO_API_STALE_UPLOADS_EXPIRY=24h` and `MINIO_API_STALE_UPLOADS_CLEANUP_INTERVAL=6h`. The harness reads the API configuration back with mc; it does not wait 24 hours to prove eventual removal. Do not apply the S3/R2 JSON example to this MinIO release.
- Never expose provider upload IDs, storage credentials or signed URLs in public logs. Run the saved collection with --no-report-events for local verification.

## Reproduce

Run memory-heavy jobs sequentially on an 8 GiB development machine. Preserve an existing MAVEN_OPTS value when setting a local heap cap.

```powershell
cd backend
$env:MAVEN_OPTS='-Xmx256m'
.\mvnw.cmd -B '-DargLine=-Xmx768m' verify
cd ..
npm --prefix frontend test -- --maxWorkers=1
npm --prefix frontend run lint
npm --prefix frontend run build
postman collection lint postman/collections/media-multipart -f warning
postman spec lint backend/src/main/resources/static/api/v1/openapi.json --issueType=syntax --no-report-events
docker compose config --quiet
docker build --target media-test -t movie-platform-media-test:performance backend
powershell -NoProfile -File tests/resilience/Test-MediaMultipart.ps1
powershell -NoProfile -File tests/performance/Measure-MediaEncoding.ps1
```

For the opt-in controlled-delay upload comparison, run `HlsOutputUploaderTests` with `MOVIE_MEDIA_BENCHMARK=true`; normal backend runs skip that timing-only fixture. The normal uploader tests use synchronization barriers to prove concurrency rather than relying on wall-clock speed assertions.

The packaged API harness creates isolated PostgreSQL, Redis and MinIO fixtures; runs the saved API collection; uploads two actual storage parts; refreshes the session; verifies only missing parts get grants; and completes twice. It removes only its own processes, containers and network. Source payloads are synthetic bytes exercising storage semantics; this harness does not claim the source is decodable. Native FFmpeg tests separately cover real synthesized video and decodable HLS.

The encoding benchmark runs one-thread and two-thread sequential 360p/720p/1080p H.264/AAC conversion in separate two-CPU, 1536 MiB containers. It alternates run order and saves measurements plus FFmpeg version under .artifacts/media-performance. Timings include container startup and filesystem mount overhead; synthetic clips do not predict feature-film quality or throughput. Use the production hardware and representative lawful inputs before selecting GPU or decode-once multi-output encoding.

## Evidence

Verification results and measured timings are recorded below after execution. Live R2 interoperability and deployed browser CORS/HTTPS remain separate from local MinIO and native FFmpeg evidence. No production speedup is inferred from a mocked-latency benchmark.

- Worker focused tests: 16 passed, including exact file/byte boundaries, configured codec threads, segment/playlist barriers, fixed timing labels and failure drain. The initial missing-behavior run failed four assertions; a temporary bypass of executor drain independently made its regression fail, then the restored implementation passed.
- Controlled-delay uploader fixture: 40 segments plus three playlists, 25 ms storage delay per write, concurrency one versus four: 1204 ms versus 352 ms (about 3.4x for this fixture). This isolates overlapping request latency; it does not measure R2 throughput or whole-video processing speed.
- Frontend multipart service, uploader, media library and compatible single PUT focused groups passed. The expired-token review fix independently went red, then 34 service tests passed; 500 and network errors do not replay creation. Frontend lint and production build passed before this final one-line request-retry change; final integrated checks are recorded separately below.
- Initial backend multipart/storage run: 29 of 30 passed, including both actual MinIO cases and all 22 upload service tests. An existing deletion API test failed in its login fixture with 503 before the endpoint assertion. That failure is retained here until the isolated/full rerun establishes its status.
- Complete host backend run: 353 tests discovered, 14 skipped, one failure and zero errors. All media suites passed, including six upload API cases, 22 upload service cases, processing, cleanup and actual MinIO storage checks. The earlier login-fixture failure did not recur. The remaining failure is `CatalogPublicCacheTests.twoInstancesShareOnePositiveAndOneNegativeColdFill` (expected 200, received 503); a subsequent isolated Catalog run reproduced it. No Catalog source was changed in this task, and its cause is not established.
- Final HLS recovery recompilation: five S3 store tests and two real-SDK HTTP recovery tests passed. The combined 26-case command still failed because of the same Catalog case. A separate `-DskipTests package` successfully rebuilt the current JAR for the API harness; this is build evidence, not a passing whole-suite claim.
- Independent task and final integration reviews found no remaining Critical or Important issues in the scoped source after the 401 and HLS recovery fixes. Provider lifecycle readback and remaining integrated runs are recorded below when complete.
- Complete isolated frontend run: **47 files / 257 tests passed**, exit 0, with one worker and a 768 MiB Node heap cap. This supersedes the interrupted concurrent run; its earlier UI failures did not recur. Existing jsdom `window.scrollTo` warning remained non-fatal. Runtime was about 295 seconds on this host.
- Packaged API multipart harness: saved Postman collection passed all eight requests; real local MinIO transfer passed two-part upload, refresh showing only the missing part, and repeated idempotent completion. The harness also read back MinIO's native stale-upload settings (24h expiry, 6h sweep). The first harness attempt exposed that login rotates the CSRF cookie; refreshing the token after login fixed the fixture. Evidence and logs: `.artifacts/media-performance/api-31892bc312`.
- Container-native FFmpeg run: `docker build --target media-test -t movie-platform-media-test:performance backend` passed **7/7** `FfmpegTranscoderTests` (40.18 seconds test time), including real synthetic video encoding and segment decode.
- Encoding benchmark: `powershell -NoProfile -File tests/performance/Measure-MediaEncoding.ps1` passed on synthetic 12-second 1080p video with audio, three sequential renditions, two repetitions, and a 2 CPU / 1536 MiB container limit. Whole three-rendition time was 74.700s and 84.759s at one codec thread (mean 79.730s), versus 92.319s and 72.949s at two threads (mean 82.634s). Two threads were about 3.6% slower on average on this constrained host, with high run-to-run spread; this does not support claiming an encoding speedup from thread count. Evidence: `.artifacts/media-performance/encoding-798caa430f`.
- Final integration checks: `docker compose config --quiet`, Postman collection lint, and OpenAPI syntax lint passed after the MinIO configuration and harness updates.
- The benchmark and uploader timing fixtures are synthetic and local. Live R2 behavior, deployed CORS/HTTPS, and production-hardware throughput remain unverified.
