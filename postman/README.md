# API checks

The authoritative OpenAPI document is [openapi.json](../backend/src/main/resources/static/api/v1/openapi.json), served at `/api/v1/openapi.json`. This collection checks the real implementation through Nginx; it is not a mock.

```powershell
postman spec lint backend/src/main/resources/static/api/v1/openapi.json --issueType=syntax --no-report-events
postman collection lint postman/collections/foundation -f warning
postman environment lint postman/environments/local.environment.yaml
postman collection run postman/collections/foundation -e postman/environments/local.environment.yaml --no-report-events
```

No API key, cloud workspace, publication or account is needed. `--env-var base_url=http://localhost:18080` overrides the target for an isolated stack. The smoke script saves console assertions and the exit status in local ignored artifacts; CI uploads those logs. CLI 1.75's optional `--output` YAML reporting requires sign-in and is deliberately omitted. Extend this contract and the saved assertions when business modules ship; do not describe unimplemented features as callable endpoints.

Postman CLI 1.75 requires a real bound `workspace.id` for workspace lint, and governance lint requires sign-in. Neither is configured here. Collection/environment lint and OpenAPI syntax lint are the local/CI checks; no placeholder workspace ID is committed.

The `identity-auth` collection runs the real CSRF/cookie handshake, generic registration and duplicate acknowledgement, login, Viewer/unverified account inspection, refresh, logout and denial of the revoked bearer token. It generates ephemeral credentials in runtime collection variables; do not export these variables or publish a run containing credentials.

```powershell
postman collection lint postman/collections/identity-auth -f warning
postman collection run postman/collections/identity-auth -e postman/environments/local.environment.yaml --no-report-events
```

The isolated `tests/resilience/Test-FoundationOperations.ps1` runs this collection through Nginx and two APIs, stops only its own Redis, then runs `identity-auth-outage`: CSRF remains available, registration returns 503 and logout returns 204. It restores Redis before the remaining monitoring checks and removes only its temporary project. Run the outage collection only against a deliberately unavailable test Redis; do not stop a developer's stack. Console evidence stays in ignored local artifacts and CI artifacts, without cloud publication.

`identity-email` adds five saved requests/assertions for CSRF, generic forgot/resend and invalid verification/reset tokens. Run/lint it with the same commands and target override. The operations script also stops only its own Mailpit, verifies registration and a retryable email job survive SMTP failure, restores Mailpit, reads the captured token in memory, confirms email, resets the password, denies reused tokens/old bearer/old password and logs in with the replacement password. It writes only a pass summary, never credentials, token values or mail bodies. The test-only Mailpit API uses a temporary loopback port; it is not a viewer-facing application API or cloud provider test.

`identity-profiles` records the real CSRF/register/login handshake, then lists, creates, renames and deletes an owned profile through the proxy. Its nine requests assert the first profile remains, name trimming, private cache headers and resource location. Cross-account denial, the one-to-three rule and ten-way concurrent creation are exercised by backend integration tests.

## Catalog core

The `catalog-core` collection checks the public published-movie page, missing-detail problem, and admin authentication. It runs without an admin credential against the local Compose stack. Admin write/role/CSRF and transactional behavior are covered by `CatalogApiTests` using a test-only admin account.

## Catalog lists and TMDB sync

The `catalog-lists-tmdb` collection checks the public list page, safe missing-list response, anonymous admin denial, and TMDB enqueue CSRF denial. It needs no admin credential or TMDB token. Admin list CRUD, publication filtering, transactional replacement, TMDB enqueue and worker behavior are covered by `CatalogListApiTests`, `CatalogTmdbSyncTests`, and `CatalogTmdbClientTests` using local test fixtures and a local HTTP stand-in.

```powershell
postman collection lint postman/collections/catalog-lists-tmdb -f warning
postman collection run postman/collections/catalog-lists-tmdb -e postman/environments/local.environment.yaml --no-report-events
```


## Catalog discovery

`catalog-resilience` checks the safe no-store 503 response while the isolated harness holds the matching fill lease. Run `.\tests\resilience\Test-CatalogDiscovery.ps1 -AdditionalCollection postman/collections/catalog-resilience` after packaging the backend. The harness releases its fixture lease, then checks ordinary Catalog behavior and real Redis outage/recovery. See [the collection guide](collections/catalog-resilience/README.md). Do not run this contention collection against an arbitrary live service.

`catalog-search-browse` saves four public checks: a bounded typo-search page, public genres, safe short-query rejection, and an empty page for an unknown genre. The typo request permits an empty catalog; the isolated smoke test seeds Interstellar and explicitly requires `intersteller` to find it while excluding a draft.

```powershell
postman collection lint postman/collections/catalog-search-browse -f warning
postman collection run postman/collections/catalog-search-browse -e postman/environments/local.environment.yaml --no-report-events
.\tests\resilience\Test-CatalogDiscovery.ps1
```

The smoke script needs Java 21, Docker and Postman CLI, plus a freshly packaged backend (`cd backend; .\mvnw.cmd -B clean verify`). It starts a loopback-only API with disposable PostgreSQL/Redis, runs saved requests and verifies immediate rename, unpublish, and actual Redis pause/recovery. It removes only its own processes/containers and saves local evidence under `.artifacts/catalog-search-browse/`. This is a direct packaged API check, not a two-API proxy or live TMDB check. The installed Postman CLI lacks `status`; cloud dependency/consumer discovery was unavailable and has not been claimed.

## Media upload foundation

`media-upload` contains three credential-free checks for private asset authentication and upload/completion CSRF denial. `media-upload-admin` acquires CSRF and asserts that an authenticated administrator submitting an empty upload body receives a safe, private 400. The latter requires `admin_access_token`; keep it in runtime variables and do not export or publish credentials.

```powershell
postman collection lint postman/collections/media-upload -f warning
postman collection lint postman/collections/media-upload-admin -f warning
.\tests\resilience\Test-CatalogDiscovery.ps1 -AdditionalCollection postman/collections/media-upload
```

The smoke command creates an administrator only in its disposable fixture database and supplies its token in memory. It runs both Media collections and existing Catalog checks against the packaged API. Real signed uploads, storage outage/recovery, metadata verification and cleanup are covered by backend tests using private MinIO, not by these saved denial checks. See [Media evidence](../docs/architecture/media-upload-verification.md).

`media-processing-admin` adds CSRF, idempotent completion of a ready asset and private state inspection. It needs runtime `admin_access_token` and `media_asset_id` for an already-ready asset. The same smoke command now seeds synthetic ready metadata in its disposable database and runs these three requests too. That fixture proves HTTP behavior; native FFmpeg and packaged-worker tests prove actual HLS generation. Lint with `postman collection lint postman/collections/media-processing-admin -f warning`. See [HLS evidence](../docs/architecture/media-hls-verification.md).

## Sandbox Billing

`billing-sandbox` checks public test pricing, anonymous subscription denial and forged webhook denial. Run against an API configured with a public fixture or your own sandbox webhook secret; an entirely missing secret returns 503 by design. `BillingSimulationTests` runs these three saved requests against an isolated real HTTP API and checks the actual Java provider client through the local Postman Stripe simulation. CI runs this opt-in suite separately.

`billing-sandbox-account` requires an ephemeral verified account's `billing_access_token`. It acquires CSRF and records hosted checkout, owned subscription and durable cancellation request assertions. Run before subscribing; an existing nonterminal subscription returns 409 on checkout. This collection has been linted; real provider-backed execution still needs sandbox credentials. Do not persist/export the token or keys.

Start the local fixture from repository root: `postman simulation run postman/simulations/billing-sandbox/billing-sandbox.sim.yaml --port 43701 --output ndjson --no-history`. Set `MOVIE_STRIPE_SIMULATION_URL=http://127.0.0.1:43701/stripe`, then run `BillingSimulationTests` from `backend/`. The fixture immediately completes test sessions and keeps only process-local fake state. Unsupported operations return 501. The explicit `billing-test` profile is required for the loopback provider endpoint; normal runtimes accept only HTTPS Stripe. See [Billing verification and real sandbox setup](../docs/architecture/billing-sandbox-verification.md).

## Private Admin HLS preview

`media-delivery-admin` records CSRF, scoped preview creation, cookie-authorized master delivery and denial of the public internal-origin route. It requires runtime `admin_access_token` and `media_asset_id`, plus delivery keys and an actual ready HLS object. Run it through the public proxy, not directly against the API. The `MediaDeliveryEndToEndTests` disposable two-API/MinIO/Nginx fixture runs this collection when `MOVIE_DELIVERY_POSTMAN=true`; CI enables it. No Viewer/Billing entitlement is implied. See [private delivery evidence and reproduction](../docs/architecture/media-private-delivery-verification.md).
