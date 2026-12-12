# Phase 05 and 06 local acceptance — 2026-12-12

Scope: complete locally reproducible functional acceptance under the existing
roadmap and designs. The user confirmed that Stripe sandbox credentials are not
available and requested all local work first. Real hosted Stripe checkout and
provider-delivered events remain external acceptance gates.

## Reproduction

From the repository root with Docker Desktop/Linux containers, Java 21, Node,
Python, the installed Postman CLI and an H.264-capable Edge browser:

```powershell
.\backend\mvnw.cmd -f backend/pom.xml -B verify
npm.cmd --prefix frontend test
npm.cmd --prefix frontend run lint
$env:JOURNEY_BROWSER_CHANNEL = 'msedge'
python tests/journey/run.py
```

The journey rebuilds the frontend and packaged application. See
[runner instructions](../../tests/journey/README.md) for resource ownership,
runtime-image behavior and environment limits. Backend verification and the
journey should run sequentially on this constrained host.

## Backend coverage added

33 acceptance cases extend the existing suite (13 Playback, seven Identity,
eight Billing deletion and five Stripe HTTP). They exercise real PostgreSQL,
Redis, security filters and module listeners; only external provider operations
or intentional failure-injection boundaries are substituted.

- Playback: verified Free trailer selection, no FULL fallback, no trailer progress,
  live source-kind checks and renewal; existing two-device and capability tests
  remain in the suite.
- Progress: numeric bounds, sequence deduplication/order, backward seeks, latest
  epoch, independent profiles, completion, source replacement, start rollback and
  a deterministic checkpoint/profile-deletion lock race.
- Identity deletion: bearer/CSRF/password/confirmation and Admin/live-session
  checks, cascades and routing receipt, synchronous-listener/queue rollback,
  retryable provider failure and a blocked profile-create/deletion race.
- Billing cleanup: known/discovered subscriptions, open checkout expiry,
  unchanged ambiguous-create identity, conservative old reservation handling,
  retries, late active provider projection and a late checkout response.
- Provider adapter: actual HTTP serialization, pinned sandbox/ownership checks,
  immediate cancellation and rejection of mismatched/live objects. These use an
  owned local HTTP server, not Stripe.

## Browser and saved API checks

No ready asset is seeded. Admin uploads distinct original synthetic MP4s: a
90-second full film and a separate six-second trailer. The actual non-root worker
downloads their private objects, runs FFmpeg and publishes HLS. Browser checks
recover each asset after reload and decode both Admin previews.

Viewer checks cover registration/queued email verification, Free trailer decoding
and FULL denial, simulated upgrade with a signed duplicate webhook, private full
playback, ten-second checkpoint, actual sixty-second renewal, bounded backward
seek acknowledgement, a second tab's new writer epoch, acknowledged progress after
abrupt tab close, profile isolation, Stop, Continue Watching/resume, completion,
an active-route final checkpoint before close, sandbox cancellation, Privacy and
password-confirmed deletion. A live media grant and bearer are rejected after
deletion, while the worker closes the simulated subscription.

The saved Free trailer, watch progress and deletion collections now contain status
and contract assertions. The journey runs their 27 requests using separately
seeded disposable accounts. No collection or workspace is published.

## Results

Accepted journey: `.artifacts/viewer-journey/20261212-115334-bc05c0/`.
`python tests/journey/run.py` exited **0**, including owned-resource teardown.
Edge `158.0.4370.61` decoded the actual worker outputs. The exact mounted JAR
SHA-256 and frontend hashes are in `metadata.json`; worker UID **101** and
FFmpeg/FFprobe versions are in `worker-runtime.txt`. No ready asset was seeded.

| Check | Observed result |
| --- | --- |
| Admin full/trailer upload | Both assets ready/playable after actual worker processing; both private previews decoded |
| Viewer journey | All twelve recorded stages passed, including real timed renewal, replaced-tab writer and final route save before close |
| Free trailer collection | 10 requests, 12 assertions, zero failures |
| Watch progress collection | 12 requests, 16 assertions, zero failures |
| Account deletion collection | 5 requests, 6 assertions, zero failures |
| Durable jobs | Email, original Billing sync, cancellation, late-event Billing sync and both deletion jobs succeeded on one attempt |
| Deletion cleanup | Both receipts completed; browser Billing tombstone has provider closure and no checkout URL |
| Playback teardown | Zero open sessions |
| Resource teardown | `cleanup.json` records zero remaining project containers/networks |

`summary.json`, `media.txt`, `jobs.txt`, `deletion.txt`, `billing-cleanup.txt`,
`sessions.json`, simulation request events, screenshots and build/service logs
preserve the observations. Admin trailer preview and accepted deletion screenshots
were also inspected visually. Expected anonymous startup refresh 401s are not
uncaught page errors. The summary's `passed` flag covers the browser; whole-run
acceptance additionally requires the Python exit code and cleanup record above.

Final backend `mvnw -f backend/pom.xml -B verify` exited **0**, BUILD SUCCESS:
**264 tests discovered, 254 executed, ten existing opt-in skips, zero failures or
errors**. This includes every added backend case and module architecture checks.
Raw output: `.artifacts/phase-05-06-backend-final.log`. The host suite skips the
existing native/packaged runtime opt-ins; this journey independently executes the
real worker/FFmpeg/HTTP simulation happy paths and is not a replacement for every
native opt-in scenario.

Final frontend test and lint commands both exited **0**: **64/64 tests** passed;
ESLint reported no errors. Raw output: `.artifacts/phase-05-06-frontend-final.log`
and `.artifacts/phase-05-06-frontend-lint.log`. The journey's TypeScript/Vite
production build passed (existing advisory for the lazy hls.js chunk size remains).
OpenAPI syntax lint and all three changed collection lints found no issues.
`git diff --check` passed. A separate final Docker project-label check found no
remaining journey containers/networks. No deployment, push or merge was performed.

## Deletion receipt navigation regression

The real browser reached DELETE 202 but then displayed Login instead of the
accepted deletion receipt. `DeleteAccount` cleared Shell's account state as an
urgent update while BrowserRouter scheduled navigation as a React transition.
The intermediate Settings render saw no account and redirected to Login.

The correction groups account clearing and navigation to the public receipt in
one `startTransition`. The new full-App regression failed on the original code
(`phase-05-06-deletion-ui-red.log`), then all 64 frontend tests passed with the
correction (`phase-05-06-frontend-final.log`). The test verifies the accepted
receipt, `/account-deleted` location and removal of authenticated Settings
navigation. No API/deletion transaction or retry policy changed.

## Review and limits

A fresh independent review identified overly broad seek assertions, an already
acknowledged route-departure check, a late-event claim stronger than its observation
and an unverified non-root claim. The implementation now bounds saved positions,
observes a distinct departure save before close, scopes the browser late-event
claim to receipt/revocation and separately verifies worker completion/tombstones,
and records/asserts the actual worker UID and FFmpeg/FFprobe versions.

Abrupt browser termination only guarantees the last server-acknowledged position.
Progress continues to commit directly to PostgreSQL before 204; Redis write-behind
and measured throughput remain Phase 07. The loopback web adapter executes real
private authorization/content endpoints; production Nginx/cache and deployed
Cloudflare/R2 are outside this journey. The worker proxy currently requires Docker
Desktop host networking support (`host.docker.internal`).

The Stripe fixture is locally authored from the saved contract subset and pinned
provider documentation; it is not provider-certified. Actual Stripe account/price
configuration, hosted browser/card flow, provider-delivered signatures, test-clock
renewal and real provider cleanup remain unverified. Production deployment,
backup/restore and performance targets remain Phase 07/08.
