# Local viewer journey — 2026-12-11

The user explicitly deferred Catalog performance to prioritize functional product
completion. This slice adds a repeatable browser acceptance runner and fixes a
native-browser transport failure found by that runner.

2026-12-12 update: [Phase 05/06 local acceptance](phase-05-06-local-verification.md)
adds actual Admin uploads/FFmpeg, trailer decoding, timed renewal, periodic saves,
tab/route departure and deletion acceptance. This original run remains historical
evidence; its seeded-ready-media and earlier acceptance limits apply to that run.

## Browser failure and correction

Contract for this correction: JWT authentication remains stateless and every unsafe
request still needs the existing cookie/masked-header CSRF handshake. Ordinary
authenticated reads/writes must retain that cookie, so interleaved requests cannot
invalidate another caller's acquired token. Explicit login/logout keep clearing it.
No endpoint, payload or response status contract changes.

The first browser run reached registration but could not submit requests. Isolated
checks showed that the loopback adapter forwarded bare browser `fetch` correctly,
while `{ fetcher: fetch }.fetcher(...)` threw `TypeError: Failed to execute 'fetch'
on 'Window': Illegal invocation`. `IdentityClient` stored the native function and
invoked it as a member, binding the client as its receiver. Mock transports had
hidden this browser requirement.

The constructor now wraps the supplied transport in an arrow function that invokes
it as a plain function. The receiver-sensitive regression failed before the fix
(one failure, five passes) and passed afterward (six passes). The browser journey
also exercises the production default transport. Pricing copy now describes the
implemented full-film playback rather than saying it is a future phase.

The next run registered/logged in and received real worker email, then verification
failed with 403. A direct API probe using a separate HTTP cookie jar, without the
browser or adapter, reproduced the cause: GET CSRF creates cookie B, authenticated
GET `/auth/me` deletes B, and a subsequent mutation with B's masked token gets 403.
Adapter diagnostics also showed the empty cookie with an expiration in 1970.

Spring Security 7.2's `sessionCreationPolicy(STATELESS)` enables the implicit
`SessionManagementFilter` under this configuration. Its stateless repository never
retains an authenticated security context; each bearer request invokes the composite
authentication strategy, including `CsrfAuthenticationStrategy`, which clears the
cookie. Refresh itself does not explicitly clear it. A frontend-only cache reset
would leave interleaving read/write races, so the fix belongs in session policy.

The backend keeps STATELESS and supplies `NullAuthenticatedSessionStrategy` only
for CSRF's session authentication hook, preventing per-request cookie clearing.
Existing explicit login/logout CSRF clearing and the unsafe-request protection
matcher remain. Spring Security 7.2 rejects explicit-authentication-strategy mode
combined with an explicitly configured session policy, so that option is not used.
The regression reuses a real cookie/masked token across authenticated reads and
two profile writes, rejects writes without the header, checks no servlet session,
and verifies logout clears the token and revokes access.
The new regression failed against the original policy (one failure, zero errors);
all eight AuthApiTests pass with the correction in the full backend run.

## Repeatable environment

See the [runner instructions](../../tests/journey/README.md). Each run rebuilds the
backend package and frontend, creates fresh owned PostgreSQL/Redis/Mailpit/MinIO,
starts the actual API and worker, and starts the existing local Postman Billing
simulation with public fixture credentials. Metadata records JAR/frontend hashes
and source status. Disposable helper containers are named, labeled and tracked;
teardown closes owned process trees and removes the project.

The downloaded Playwright Chromium was blocked by Windows Application Control.
The installed Edge channel launches successfully and supports H.264/AAC. No system
policy was changed. The chosen channel and actual version appear in the summary.

## Accepted local run

`python tests/journey/run.py` with `JOURNEY_BROWSER_CHANNEL=msedge` exited zero,
including teardown. Evidence directory:
`.artifacts/viewer-journey/20261211-203600-79ed7b/`.
Browser: Edge `158.0.4370.61`, headless. Packaged JAR SHA-256:
`d00d6b3975a118d547139b3f7a5a00f817ee14782adbbf14c5e54967969bd07e`.
Frontend hashes and source status are in `metadata.json`.

| Assertion | Observed result |
| --- | --- |
| Register/login, queued email and verification | Real UI, API, worker and Mailpit; unverified and verified-Free full-film starts denied |
| Upgrade | Simulated hosted/provider checkout; signed webhook delivered twice; one successful Billing sync job activates Premium |
| Private playback and progress | Real HLS decoded frames; pause/seek saved approximately twelve seconds; anonymous media and missing-CSRF writes denied |
| Profiles and resume | Second owned profile has empty history in API and UI; original profile resumes and decodes a frame at approximately 12.167 seconds; foreign profile denied |
| Writer and completion | Live session with old epoch returns 409; completed film disappears from Continue Watching |
| Stop and cancellation | Both Stop requests return 204; database has zero open sessions; real cancellation worker confirms simulated period-end cancellation while Premium remains active |

Final database checkpoint: `29.099999 / 30.016` seconds, `completed=true`, sequence
three. `identity.email`, `billing.sync` and `billing.cancel` each succeeded on one
attempt. `summary.json`, `jobs.txt`, `progress.txt`, `sessions.json`, service/build
logs and two screenshots preserve the observations. The resumed screenshot was
also inspected visually. No uncaught page errors were observed. Startup's anonymous
refresh 401s are expected and are not journey failures.

`cleanup.json` contains no remaining project containers or networks; a separate
Docker-label/process check also found no owned Docker resources or fixture JVMs.

## Verification and acceptance boundary

Full backend `mvnw -f backend/pom.xml -B verify` passed after the correction:
231 tests discovered, 221 successful, ten existing opt-in skips, zero failures or
errors; packaged JAR built successfully. Raw output:
`.artifacts/journey-backend-verify-final.log`. The new auth regression is included.
All 63 frontend tests passed across eleven files. Frontend lint and OpenAPI syntax
lint also passed (no issues). Syntax checks passed for the browser/adapter modules
and Python runner. The installed Postman CLI does not provide `postman status`;
the required local simulation and spec lint commands are available.

Synthetic HLS is generated and uploaded privately, and a ready Media asset is
explicitly seeded. This does not test Admin upload or the transcode job lifecycle.
The browser decodes the resulting HLS through a loopback adapter and the real
backend private-media authorization/content endpoints; production Nginx/cache and
Cloudflare/R2 acceptance remain separate.

The provider hosted page and Stripe API are simulated. Signed webhook replay and
actual durable worker projection/cancellation are local evidence, not proof of
real Stripe checkout, card handling or webhook delivery. Concurrency, multiple-tab
ordering, profile-deletion races, outages, session renewal and load targets require
their own scenarios. Navigation follows an explicit Stop; active-route teardown,
abrupt tab closure and the periodic checkpoint timer are not covered by this run.
Progress still commits directly to PostgreSQL; Redis
write-behind remains unimplemented. Catalog performance acceptance remains failed
and is now deferred by the user.
