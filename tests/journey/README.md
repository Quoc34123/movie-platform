# Local viewer journey

Run from the repository root. Prerequisites: Docker Desktop/Linux containers,
Python 3, Node/npm, Java 21+, installed Postman CLI with `simulation run`, and
`npm --prefix frontend ci`. The runner rebuilds both the packaged backend and
frontend before starting services. It packages with tests skipped; backend unit
and integration verification is a separate command.

The worker-to-host proxy uses Docker Desktop's `host.docker.internal`; native
Linux Docker networking is not an accepted environment for this runner yet.
The runner records the actual worker UID and rejects root, and records FFmpeg/
FFprobe versions. Fixture generation uses the host UID/GID on POSIX bind mounts.

```powershell
npm.cmd --prefix frontend ci
# Use the installed Edge channel on Windows (also supports H.264/AAC).
$env:JOURNEY_BROWSER_CHANNEL = 'msedge'
python tests/journey/run.py
```

Alternatively install Playwright's Chromium with
`npx --prefix frontend playwright install chromium` and leave the channel unset.
The chosen browser must support the generated H.264/AAC HLS fixture. The actual
channel/version is recorded in `summary.json`; this machine's application-control
policy blocks the downloaded Chromium, so its acceptance run uses installed Edge.

The script creates a unique Compose project with disposable PostgreSQL, Redis,
Mailpit and private MinIO. Published ports bind only to loopback. The packaged
API runs on the host. The non-root worker runs in a FFmpeg runtime container with
the **freshly built JAR mounted read-only**; no application code from a previously
built image is used. `JOURNEY_WORKER_IMAGE` defaults to `movie-platform-worker:local`;
if absent, the runner builds the Dockerfile's worker target. An internal proxy
shares the worker's loopback namespace to reach the host Postman Billing simulation
without weakening the adapter's loopback-only test profile. Both use public fixture
credentials. A loopback web adapter serves the production build
and forwards private HLS through the real backend authorization/content endpoints.

Assertions cover Admin upload of distinct synthetic FULL/TRAILER MP4s, actual
FFmpeg processing, asset recovery after reload, decoded private previews, browser
registration/login, queued SMTP verification, Free trailer decoding and full-film
denial, simulated checkout and signed/replayed webhooks, worker Premium projection,
decoded private full film, periodic checkpoints, actual sixty-second renewal,
successful Stop and active-route close, Continue Watching/resume, owned-profile
isolation, replaced tab writer denial, acknowledged progress after abrupt tab
closure, foreign-profile denial, completion removal, period-end cancellation,
Privacy and password-confirmed deletion, immediate live token/media revocation and
asynchronous simulated provider closure. Three saved Postman collections then run
27 requests with assertions using separate disposable test accounts.

Evidence is local and ignored under `.artifacts/viewer-journey/<run>/`: build/service
logs, frontend/JAR hashes, source status, screenshots, job state and assertion
summary. A nonzero exit is failure; do not treat build/startup alone as acceptance.
Processes, helper containers, service containers and the owned network are cleaned
up in `finally`. No existing project data or shared containers are changed.

No ready Media asset is seeded: both assets must pass real upload/transcoding.
The generated 90-second FULL and separate six-second TRAILER clips are original
synthetic fixtures. Abrupt closure verifies acknowledged state only; a browser
cannot guarantee a final unacknowledged write. This does not establish production
Nginx/cache, real Stripe hosted checkout or event delivery, deployed Cloudflare/R2,
dependency outages or load targets. Backend integration tests separately exercise
device concurrency, transaction rollback, sequence/epoch ordering and deletion races.
The provider page is explicitly intercepted and labeled simulated. Postman runs
locally with `--no-history`; no collection/workspace is published.
