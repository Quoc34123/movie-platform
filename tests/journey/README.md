# Local viewer journey

Run from the repository root. Prerequisites: Docker Desktop/Linux containers,
Python 3, Node/npm, Java 21+, installed Postman CLI with `simulation run`, and
`npm --prefix frontend ci`. The runner rebuilds both the packaged backend and
frontend before starting services. It packages with tests skipped; backend unit
and integration verification is a separate command.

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
Mailpit and private MinIO. Published ports bind only to loopback. The real packaged
API/worker run on the host, using the existing Postman Billing simulation and its
public fixture credentials. A loopback web adapter serves the production build
and forwards private HLS through the real backend authorization/content endpoints.

Assertions cover browser registration/login, queued SMTP verification, unverified
and verified-Free playback denial, simulated checkout and a signed/replayed webhook,
worker Premium projection, decoded private video frames, persisted checkpoints,
successful Stop requests, Continue Watching/resume, two owned profiles' isolated
history in API/UI, stale writer rejection, an existing foreign profile denial,
completed-film removal and queued cancellation.

Evidence is local and ignored under `.artifacts/viewer-journey/<run>/`: build/service
logs, frontend/JAR hashes, source status, screenshots, job state and assertion
summary. A nonzero exit is failure; do not treat build/startup alone as acceptance.
Processes, helper containers, service containers and the owned network are cleaned
up in `finally`. No existing project data or shared containers are changed.

This uses a generated synthetic video and seeded ready asset. It does not test
Admin upload/transcoding jobs, production Nginx/cache, real Stripe hosted checkout
or webhook delivery, deployed Cloudflare/R2, outages, concurrency or load targets.
The provider page is explicitly intercepted and labeled simulated. Postman runs
locally with `--no-history`; no collection/workspace is published.
