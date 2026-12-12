# Authorized Premium playback sessions

2026-12-12 update: [Phase 05/06 local acceptance](phase-05-06-local-verification.md)
adds trailer/progress/deletion runtime tests and browser acceptance with actual
uploads, timed renewal, periodic saves, profile/tab isolation and active departure.
Original checks and limits below describe the earlier slice, not the later run.

Date: 2026-12-10. Branch: `feature/playback-authorized-sessions`, based on merged My List commit `14e4508`.

## Operation and contract

From film detail, authenticated viewers open **Watch with Premium**, select an owned profile and explicitly start a ready full film. Email must be verified and Billing must currently grant Premium. Playback uses native HLS or lazy hls.js, renews every sixty seconds and retains the current player/position when the manifest is unchanged. It does not save watch progress. Failed renewal stops playback. Stop or leaving the page disposes the player and requests closure.

The [OpenAPI contract](../../backend/src/main/resources/static/api/v1/openapi.json) defines POST `/api/v1/playback/sessions`, POST `/api/v1/playback/sessions/{id}/renew` and DELETE `/api/v1/playback/sessions/{id}`. All require live bearer authentication and CSRF; all responses, including denials, are `no-store`. Start takes profile/movie UUIDs, returns session/asset IDs, same-origin manifest URL and expiry, and sets a scoped HttpOnly/SameSite=Strict viewer cookie. `Secure` follows the existing deployment setting. Tokens and storage URLs are absent from JSON. Missing/foreign resources share 404; access gates deny with 403, device capacity with 409, unavailable delivery with 503. Renew and close are bound to the authenticated account and Identity `sid`; expired sessions cannot be renewed. Close is idempotent.

Playback owns V13 `playback_sessions`, with UUID references and no cross-module foreign keys or SQL. Identity supplies owned-profile locking and live login status, Billing supplies entitlement, Catalog supplies published movies, and Media supplies the latest ready full-film asset and private delivery grant. Starting the same profile/movie/asset on the same live Identity session reuses its active playback UUID. Changing that selection replaces the UUID and invalidates old grants.

An account row lock serializes start/renew/close/profile deletion, with at most two unexpired Identity login sessions playing per account. This is an initial PostgreSQL implementation and remains enforced without Redis. A login session represents a device slot; it is not hardware attestation. Closed/expired rows are reclaimed on start. Logout/entitlement revocation denies the next object request, while the stale slot can retain capacity for at most 120 seconds. Profile deletion removes Playback rows synchronously in the same transaction, including rollback.

Media's viewer capability has a distinct v2 signing domain and binds asset, processing generation, playback UUID and expiry. Before every HLS object, including edge cache hits, Media checks the signed capability, live session/asset binding, Identity session, verification, profile ownership, entitlement, publication and current ready generation. Denial reads no content. Existing v1 Admin preview remains independent. Originals have no delivery route; authorization/provider failures fail closed. This adds no Media dependency on Playback internals.

Frontend lifecycle writes share a queue across route/profile changes. This orders create, renew (including its cookie response) and close before a replacement start. Late creation closes before releasing the queue; unacknowledged closes are retried before a new start. A stopped component ignores stale renewal state. This prevents delayed DELETE or Set-Cookie responses from breaking a restarted session.

## Reproduction

```powershell
cd backend
.\mvnw.cmd -B clean verify
cd ../frontend
npm.cmd test
npm.cmd run lint
npm.cmd run build
cd ..
postman spec lint backend/src/main/resources/static/api/v1/openapi.json --issueType=syntax --no-report-events
postman collection lint postman/collections/playback-sessions -f warning
.\tests\resilience\Test-CatalogDiscovery.ps1 -AdditionalCollection postman/collections/playback-sessions
docker build -t movie-platform-delivery-api:local backend
cd backend
$env:MOVIE_DELIVERY_E2E='true'
$env:MOVIE_MEDIA_API_IMAGE='movie-platform-delivery-api:local'
.\mvnw.cmd -B '-DargLine=-Xmx384m' '-Dtest=MediaDeliveryEndToEndTests' test
Remove-Item Env:MOVIE_DELIVERY_E2E,Env:MOVIE_MEDIA_API_IMAGE
```

The saved collection runs against the real packaged API with disposable PostgreSQL/Redis and public local fixture credentials. Synthetic ready metadata verifies authorization, not decoding or an actual Stripe checkout. The separate container test uses two packaged APIs, Nginx proxy/private edge and MinIO; it verifies warm-cache authorization and concurrent device limits during an actual Redis pause. CI lints and runs the saved collection and extends the existing gateway acceptance test.

## Verification results

- Initial authenticated start test failed with 404 instead of 201 before implementation. Initial UI tests failed on the missing module. Two review-found Stop/restart regressions failed before the lifecycle fix.
- `cd backend; .\mvnw.cmd -B clean verify`: 197 tests, zero failures/errors, 10 environment-gated skips; JAR built. All 11 Playback integration cases passed, including real PostgreSQL concurrency, replacement, live login expiry/logout, entitlement/verification/publication gates, deletion rollback and renewal expiry after a lock wait. A subsequent `-DskipTests package` refreshed the documentation resource in the tested runtime artifact.
- `cd frontend; npm.cmd test`: 62 tests across 11 files passed after the final queue fix; ESLint passed without warnings and production build passed. Existing Vite warning for the lazy hls.js chunk above 500 kB remains. Earlier runs concurrent with heavy Java/Docker work timed out across existing and new UI tests; the final default command passed with that work stopped, without increasing test timeouts or changing assertions.
- OpenAPI syntax lint: no issues. `postman collection lint postman/collections/playback-sessions -f warning`: 17 request files, zero warnings/errors.
- `tests/resilience/Test-CatalogDiscovery.ps1 -AdditionalCollection postman/collections/playback-sessions`: exit 0 against the real packaged API with disposable PostgreSQL/Redis. All 17 Playback requests and 17 assertions passed, plus four Catalog requests and actual Redis outage/recovery, rename and unpublish checks. This uses direct loopback HTTP and synthetic ready Media metadata, not browser playback or provider simulation.
- Built `movie-platform-delivery-api:local` from the implemented backend, then ran `MOVIE_DELIVERY_E2E=true`, `MOVIE_MEDIA_API_IMAGE=movie-platform-delivery-api:local`, `mvnw -B -DargLine=-Xmx384m -Dtest=MediaDeliveryEndToEndTests test`: exit 0, one container acceptance test passed with no skips. Two packaged APIs, proxy/private Nginx edge and MinIO verified playlist/segment MISS/HIT, unsigned/forged/expired/cross-asset/cross-generation denial, private origin/internal denial and unavailable authorizer/storage behavior. Viewer requests hit the already warm cache; changing verification/entitlement or closing the session denied access immediately. Three concurrent fresh Identity sessions across both APIs during a Redis pause returned exactly 201, 201 and 409. The synthetic HLS bytes do not establish video decoding.
- Fresh read-only branch review found the Stop/restart race. The tested fix pass orders lifecycle requests across navigation and retries failed closes; a second correction included renewal response completion to prevent stale cookies. Reviewer confirmed no remaining blocker in that fix.

Raw local output remains in ignored `.artifacts/playback-sessions/` and `.artifacts/catalog-search-browse/`. Postman CLI 1.75 runs locally with `--no-report-events`; no cloud workspace, organization dependency graph or remote CI result is claimed.

## Remaining acceptance

Free trailers, progress every ten seconds, resume, Continue Watching, account deletion and Redis progress write-behind are future slices. The combined roadmap entries remain open. Actual browser decoding, deployed Cloudflare/R2 delivery, real Stripe sandbox checkout/cancellation, production host behavior and throughput targets remain unverified. These local checks establish session/API/gateway behavior, not full Phase 06 acceptance.

References: [design](../superpowers/specs/2026-12-10-playback-sessions-design.md), [implementation plan](../superpowers/plans/2026-12-10-playback-sessions.md).
