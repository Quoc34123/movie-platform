# Movie Streaming Platform

A full-stack movie streaming platform built with React, TypeScript, Spring Boot, PostgreSQL, and Redis.

## Project Status

Under development: Identity, Catalog, private Admin uploads/FFmpeg/HLS previews, sandbox Billing, My List, Free trailers, Premium playback, progress/resume and account deletion are implemented locally. The [Phase 05/06 local journey](docs/architecture/phase-05-06-local-verification.md) passes with actual uploads/transcoding, decoded video, periodic progress, session renewal, profile/tab isolation and deletion/provider cleanup using simulated Stripe. Hosted Stripe test-mode checkout and core provider event delivery have also been exercised; remaining provider scenarios are tracked in the [billing verification](docs/architecture/billing-sandbox-verification.md). See the [roadmap checklist](docs/roadmap.md).

Phase 08 deployment preparation is documented in the [production handover](docs/production/handover.md): HTTPS Compose overlay, secret/route preflight, off-host backup and restore drill tools, alert rules, CI configuration checks, and an external k6 smoke scenario. DuckDNS points to the local Windows machine, but public routing is blocked; see the [Windows deployment status](docs/production/windows-duckdns.md). An isolated [ngrok preview](docs/production/windows-ngrok-preview.md) can avoid router changes after provider configuration is complete. Intermittent API 503 and Phase 07 load failures are launch blockers; no production deployment or off-host restore has been claimed.

## Architecture

The platform follows a Modular Monolith architecture with a separate background worker.

One Java artifact runs as two API processes and a non-web worker. Each module exposes only its root-package contracts; controllers, entities and repositories are internal. Spring Modulith checks these rules in CI. PostgreSQL jobs join the caller's transaction and use bounded retries, leases and heartbeat renewal.

Read the [architecture and failure policies](docs/architecture/foundation.md), [ADR 0001](docs/decisions/0001-modular-runtime-and-durable-jobs.md), [verification evidence](docs/architecture/verification.md) and [worker guide](worker/README.md).

Business modules:

- Identity
- Billing
- Catalog
- Search
- Media
- Playback
- Activity

## Technology Stack

- Frontend: React, TypeScript, Vite
- Backend: Java 21, Spring Boot, Maven
- Database: PostgreSQL, Flyway
- Cache: Redis
- Video: FFmpeg, HLS
- Storage: Cloudflare R2, MinIO
- Infrastructure: Docker Compose, Nginx
- CI/CD: GitHub Actions

## Getting Started

### Prerequisites

- Java 21
- Node.js LTS
- Docker Desktop
- Git
- Windows PowerShell 5 or PowerShell 7, and curl, for local seed/verification scripts

### Start the Complete Local Stack

```powershell
Copy-Item .env.example .env
docker compose up -d --build --wait
```

Open http://localhost:8080. Nginx serves the frontend and balances `/api/` across two backend containers. Actuator routes are internal and blocked at the public proxy. All published local service ports bind to loopback. These files are a local stack, not a production deployment with TLS or production credentials.

Prometheus at http://localhost:9090 scrapes both APIs on the unpublished management port 9091. Grafana at http://localhost:3000 loads the **Movie Platform Foundation** dashboard; use the local monitoring credentials configured in `.env`. Host development with the explicit `local` profile binds management to `127.0.0.1`. Monitoring has bounded memory and three-day/512 MB Prometheus retention. The worker remains non-web. Provisioned metrics cover API availability, request rate, latency and JVM heap. Phase 08 adds alert rules and a backup success metric; notification delivery and business/queue alerts still require production setup.

Seed the private legal sample and process a repeatable sample job:

```powershell
.\scripts\Seed-Local.ps1
docker compose logs worker
docker compose exec postgres psql -U movie_user -d movie_platform -c "SELECT type, status, attempts FROM platform_jobs;"
```

The command verifies and stores the original **Sintel 480p trailer** and a JSON movie/rights manifest in the private `movie-platform-samples` MinIO bucket, initializes the separate private `movie-platform-media` upload bucket, then enqueues the side-effect-free `foundation.noop` job. A repeat run leaves the sample objects unchanged and creates no duplicate job. These are fixtures for later Catalog/Media ingestion; they do not create a published movie, playable asset or account.

The first run downloads 4.4 MB from Blender over HTTPS and checks the pinned size/SHA-256 before any storage write. Verified bytes and attribution are cached under ignored `.artifacts/legal-samples/`; later runs use that cache. A bad cache, conflicting object, existing bucket policy, authentication failure or anonymous access fails the command. The seed never overwrites existing content or changes a bucket policy. If SQL seeding fails after storage succeeds, rerun the command; verified objects are retained. Storage and SQL are not a distributed transaction.

The tool uses a digest-pinned official AWS CLI container, local Compose credentials and the fixed `http://minio:9000` endpoint. It does not contact AWS or R2. Reports are in `.artifacts/legal-sample-seed/` and describe the last successful run; a later failed attempt leaves those files unchanged. Always check the command exit code for the current attempt. The previous SQL-only command remains available as `docker compose --profile tools run --rm seed`.

If infrastructure is already running and you prefer host development, start only dependencies with `docker compose up -d postgres redis minio mailpit`, then use the commands below. Avoid running a containerized and host application on the same HTTP port; `.env.example` lists configurable host ports.

### Start Backend

```powershell
cd backend
.\mvnw.cmd spring-boot:run "-Dspring-boot.run.profiles=local,api"
```

To run a worker on the host, use `spring-boot:run "-Dspring-boot.run.profiles=local,worker"`. Never activate `api` and `worker` together. The `prod` profile requires `DATABASE_URL`, `DATABASE_USER`, `DATABASE_PASSWORD` and `REDIS_HOST`; local credentials are only in the explicit `local` profile. A bare backend startup has no database fallback.

### Start Frontend

```powershell
cd frontend
npm ci
npm run dev
```

### Provision a local administrator

Build the backend package, then run from the repository root:

```powershell
.\scripts\New-LocalAdmin.ps1 -Email admin@example.com
```

The command prompts for a hidden password (at least 12 Unicode characters, at most 72 UTF-8 bytes), starts a dedicated non-web process, and creates an unverified ADMIN with one `Admin` profile. It refuses existing email addresses; it never promotes a viewer or resets credentials. It uses the explicit `admin` profile with local database defaults (`POSTGRES_*`/`MOVIE_POSTGRES_PORT`), overridable through `SPRING_DATASOURCE_*`. Extra profiles activated by inherited includes/groups are rejected before beans start; configure the database through those environment variables instead. The launcher temporarily supplies the password through the child environment and restores the parent environment; passwords never belong in command arguments or `.env.example`. Local defaults are not production provisioning instructions.

Account/profile persistence, public registration/login, JWT/refresh sessions,
queued email verification and profile pages are implemented locally. The CLI
command creates an administrator; sign in through the normal Login page afterward.
See [Identity authentication evidence](docs/architecture/identity-auth-verification.md)
and [frontend verification](docs/architecture/identity-frontend-verification.md).

### Local Services

| Service | URL |
|---|---|
| Full stack frontend and API | http://localhost:8080 |
| Host Vite development | http://localhost:5173 |
| Public API health | http://localhost:8080/api/v1/health |
| MinIO | http://localhost:9001 |
| Mailpit | http://localhost:8025 |
| Prometheus (local only) | http://localhost:9090 |
| Grafana (local only) | http://localhost:3000 |

## Documentation

Authenticated viewers can save published films separately for each profile using **My List** at `/my-list` or the controls on a movie detail page. Deleting a profile removes its saved films in the same transaction. See [My List operation and verification](docs/architecture/activity-my-list-verification.md).

Verified Premium viewers can open **Watch with Premium** from a movie detail page, select a profile and start a ready full film. Playback renews its private session every sixty seconds, with at most two active signed-in devices per account. Stop or navigation closes the session; live access checks apply before each media cache hit. See [playback operation and evidence](docs/architecture/playback-sessions-verification.md).

Verified Free accounts can choose **Watch trailer (Free)** for published films with a ready trailer clip. Admin Upload now classifies each separate source as Full film or Trailer; existing sources default to Full film. Server-bound source types keep full films behind Premium, and trailer playback does not write full-film progress. This implementation has compilation/lint and read-only review evidence; runtime/browser security acceptance remains open. See [trailer operation, rollout and limits](docs/architecture/free-trailers-verification.md).

Progress checkpoints, resume and profile-specific **Continue Watching** at `/continue-watching` are now implemented. The latest started full-film playback owns the progress writer; old devices/tabs cannot reuse an older writer epoch. Checkpoints write directly to PostgreSQL nominally every ten seconds, with best-effort final checkpoints on Stop/navigation. Failed saves display a warning. The [local viewer journey](docs/architecture/viewer-journey-verification.md) now verifies decoded private video, pause/seek checkpoints, Stop/resume, profile isolation and completed-film removal. Concurrency, outages, periodic timing and abrupt departure remain open. See [progress behavior and verification limits](docs/architecture/watch-progress-verification.md). Redis progress write-behind remains upcoming.

Architecture decisions and policies are in `docs/`. The [OpenAPI contract](backend/src/main/resources/static/api/v1/openapi.json) is served at `/api/v1/openapi.json`; [saved Postman checks](postman/README.md) exercise the real proxy. The contract covers implemented foundation, Identity, Catalog and Media operations. Private HLS authorization is verified locally for Admin preview. ERD, the full ADR set, remaining business contracts, remaining Viewer security scenarios, cloud edge deployment, operational alerts, backups and production/load evidence remain acceptance work in the [roadmap](docs/roadmap.md).

API errors use English RFC 9457 JSON with `code` and `requestId`. A valid `X-Request-ID` (1–64 ASCII letters/digits/dot/underscore/hyphen) is returned; absent/invalid IDs are replaced. Error bodies omit query parameters, rejected values and exception messages. JSON request logs correlate that ID with method, normalized route, status and duration; request bodies and authentication headers are not logged. Identity authenticates bearer tokens against live PostgreSQL sessions; the fallback user remains disabled.

## Authentication backend

The [API contract](backend/src/main/resources/static/api/v1/openapi.json) exposes register, login, refresh, logout, logout-all, current account and CSRF bootstrap under `/api/v1/auth`. Before any authentication POST, GET `/api/v1/auth/csrf`, retain its cookie and send the returned masked `token` in `X-CSRF-TOKEN`. Login clears the CSRF cookie, so bootstrap again before refresh or logout. Send the returned access token as `Authorization: Bearer …` for `me` and `logout-all`; cookies alone do not authenticate these routes.

Access tokens last at most ten minutes. Refresh cookies are HttpOnly and SameSite=Strict, rotate on use and expire thirty days after login without extending the session. Reusing a consumed refresh token revokes its session family, including its access tokens. Logout revokes one family; logout-all revokes all account sessions. Only refresh hashes are stored. Expired/used session records currently remain in PostgreSQL; scheduled retention cleanup is future work.

`.env.example` contains a public development signing key and disables Secure cookies for local HTTP. Production must supply a private random `MOVIE_JWT_SECRET` of at least 32 UTF-8 bytes and `MOVIE_AUTH_COOKIE_SECURE=true` over HTTPS; secure cookies use the `__Host-` prefix. Do not deploy the example key. API startup rejects missing/short keys; worker/admin non-web processes do not need this setting. Nginx overwrites forwarded client addresses; Cloudflare real-client-IP trust must be configured during production deployment.

Redis shares fixed-window limits across APIs: 60 attempts per IP and five per normalized account email in sixty seconds for register/login/resend/forgot (refresh/confirm/reset use the IP limit). Redis failure returns 503 for these operations; logout and logout-all still revoke sessions using PostgreSQL. Duplicate registration uses the same acknowledgement as a new account. Accounts are created as unverified Viewers. See [authentication verification](docs/architecture/identity-auth-verification.md).

Authenticated users manage their own profiles at `GET/POST /api/v1/profiles` and `PATCH/DELETE /api/v1/profiles/{profileId}`. Send the access token in `Authorization: Bearer …`; POST, PATCH and DELETE also need a fresh CSRF cookie/token pair. The API takes the account ID from the validated bearer token and returns 404 for absent or foreign profile IDs. It keeps one to three profiles per account, trims valid names, returns 201 with `Location` on create and uses `Cache-Control: no-store` for every response. See the [profile API contract](backend/src/main/resources/static/api/v1/openapi.json) and [verification record](docs/architecture/identity-profile-api-verification.md).

Registration now queues verification mail in the same transaction. The worker sends it to local Mailpit; an SMTP failure leaves the account created and the job retryable. `/api/v1/auth/verification/resend` and `/password/forgot` accept `{email}` with generic 202 acknowledgements. `/verification/confirm` accepts `{token}`; `/password/reset` accepts `{token,password}`. All require the same CSRF handshake. Tokens expire after 24 hours / 30 minutes respectively and can be consumed once. Resend replaces the previous token of its purpose. Reset atomically changes the password, revokes all sessions and invalidates outstanding email tokens; it does not verify email or log in. Bootstrap CSRF again after reset.

Open Mailpit at http://localhost:8025 to inspect local messages. Links use the configured `MOVIE_PUBLIC_URL` and URL fragments, which the frontend `/verify` and `/reset` screens consume and remove from browser history. Never log tokens or place them in query strings.

The frontend provides Register, Login, Verify, Reset, Profiles and Settings, plus Catalog and Premium Watch screens. Access tokens stay in browser memory; the HttpOnly refresh cookie restores a session after reload. The UI fetches a masked CSRF token before mutations and reacquires it after login. Profile management enforces the server's one-to-three profile rules and shows safe English API errors. See [Identity frontend verification](docs/architecture/identity-frontend-verification.md).

Set `MOVIE_EMAIL_TOKEN_KEY` to a base64-encoded random 32-byte key shared by API and worker. `.env.example` and local/test profiles contain a public fixture only. Jobs contain UUID references; delivery secrets are AES-GCM encrypted and removed after completion/invalidation. Drain or migrate pending deliveries before rotating this key. SMTP sender/timeouts use `MOVIE_EMAIL_FROM`, `MOVIE_SMTP_HOST`, `MOVIE_SMTP_SERVER_PORT` and optional username/password/auth/STARTTLS settings; Compose defaults to its private Mailpit. For real mail, set your provider's SMTP host, port, username, password and approved sender in the ignored `.env`; authenticated STARTTLS typically uses port 587 with `MOVIE_SMTP_AUTH=true` and `MOVIE_SMTP_STARTTLS=true`. Recreate both APIs and the worker after changing settings. Delivery is at least once: a crash after SMTP acceptance can still duplicate a message. See [email verification evidence and limits](docs/architecture/identity-email-verification.md).

When deploying under a different domain, set `MOVIE_PUBLIC_URL` to that exact public origin before starting checkout or sending mail. For the base Windows Compose stack, run `./scripts/Set-PublicUrl.ps1 -PublicUrl https://your-domain.example -Apply`; for deployment overlays use the command without `-Apply` and recreate API/worker with the same overlay and environment file used to deploy. Billing success (`/payment/pending`), cancellation (`/payment/cancelled`) and email links share this trusted setting. Redirects do not trust arbitrary browser/forwarded headers. Existing Stripe checkout sessions retain their original return URLs until expired; finish them on their original site or expire them in the Stripe test dashboard before starting a new checkout. Never clear billing rows to force a new payment. Previously delivered emails also retain their old links; request a new verification email after changing domains.

## Catalog

Catalog movie and genre administration is available under `/api/v1/admin/movies` and `/api/v1/admin/genres`. Writes require an ADMIN bearer token plus the existing CSRF handshake; VIEWER tokens cannot change Catalog data. Admins set `published: false` for drafts and `published: true` to make movies visible. `GET /api/v1/movies` and `GET /api/v1/movies/{id}` show only published movies and return `Cache-Control: public, max-age=60`; admin responses and errors are `no-store`. Movie pages use `limit` (1–50) and a `before` UUID cursor; genre pages use `limit` and an `after` UUID cursor. The [API contract](backend/src/main/resources/static/api/v1/openapi.json) and [verification record](docs/architecture/catalog-core-verification.md) describe payloads and limits.

Curated lists are managed under `/api/v1/admin/lists`; public `/api/v1/lists` and `/api/v1/lists/{slug}` show published lists and currently published member movies. An admin can enqueue a metadata refresh for an existing movie with `POST /api/v1/admin/movies/{id}/tmdb-sync` and `{ "tmdbId": 550 }`. The worker uses `MOVIE_TMDB_TOKEN` from its environment to fetch TMDB details and may update title, overview and release year. Keep the token server-side; the API request and durable job contain no credential. An unset token makes the job fail safely; retries are bounded and existing movie data stays intact. See the [lists and TMDB verification record](docs/architecture/catalog-lists-tmdb-verification.md) and [saved API requests](postman/README.md). Cache invalidation, FTS and frontend browse remain Phase 04 work. TMDB attribution is available from the frontend Credits page.

## Verification

```powershell
cd backend
.\mvnw.cmd -B clean verify
```

Docker must be running for integration tests. Testcontainers owns isolated PostgreSQL 17 and Redis 7 instances; no prestarted test database is required. Tests cover module boundaries, API/worker isolation, transactional enqueue rollback, concurrent deduplication/claiming, lease renewal/recovery, stale claim rejection and retry exhaustion.

```powershell
cd frontend
npm ci
npm run lint
npm test
npm run build
```

CI also builds and starts the Compose stack, checks frontend/API/proxy access, verifies the legal sample seed twice and checks sample-job completion. Performance numbers in the project plan are targets, not measured results.

Run the focused seed checks using an isolated MinIO project:

```powershell
.\tests\resilience\Test-LegalSampleSeed.ps1
```

They verify source integrity, stored attribution, private access, repeatability, invalid credentials and refusal of a public policy or conflicting object. The test changes only its own temporary MinIO project. See [sample seed evidence and boundaries](docs/architecture/legal-sample-seed-verification.md).

Run the isolated API/monitoring smoke test (requires Postman CLI, Docker Compose 2.24.4+ and Windows PowerShell 5 or PowerShell 7):

```powershell
.\tests\resilience\Test-FoundationOperations.ps1
```

It uses a unique Compose project, fresh volumes and temporary loopback ports, runs the saved Postman assertions, checks private routing, both scrape targets, the dashboard, sample dispatch and correlated JSON logs, then removes only its own stack. Reports are kept under `.artifacts/foundation-operations/`.

CI uses digest-pinned Gitleaks/Trivy images for source secrets, frontend runtime/development dependencies and actual backend/frontend runtime-image dependencies. All findings are retained; fixed High/Critical vulnerabilities fail the gate. These configured gates do not imply a remotely observed green CI run. Run the same checks locally after building the scan targets:

```powershell
docker build -t movie-platform-backend:ci backend
docker build -t movie-platform-web:ci frontend
.\tests\security\Test-SecurityScans.ps1 -IncludeImages
```

Reports are in `.artifacts/security/` and uploaded by CI. A scanner/network failure fails the check; it does not count as a clean scan. The source-only job scans the frontend lockfile; backend dependency evidence comes from the actual packaged Java image, avoiding a second remote resolution of Maven BOMs. See [verification evidence](docs/architecture/foundation-operations-verification.md) for results and limits.

## Sandbox Billing

Pricing (`/pricing`) and account Subscription (`/subscription`) support Stripe test-only hosted checkout, signed durable webhook inbox, worker subscription projection and queued cancel-at-period-end. Both pages display a permanent sandbox banner; checkout requires a verified email. Real card data never passes through the application. Return URLs do not grant Premium.

Configure optional `MOVIE_STRIPE_SECRET_KEY`, `MOVIE_STRIPE_PRICE` and `MOVIE_STRIPE_WEBHOOK_SECRET` in an untracked environment. Live keys are rejected; the supported price is recurring USD 10.00/month, quantity one, no trial. Missing configuration leaves checkout unavailable. [Reproduction, setup and verification limits](docs/architecture/billing-sandbox-verification.md) distinguish local HTTP simulation from the remaining real Stripe sandbox acceptance. Premium playback reads the resulting live entitlement.

## Local viewer acceptance

The [browser journey runner](tests/journey/README.md) builds the app and creates
disposable services for register, email verification, simulated upgrade, private
video playback, saved progress, Continue Watching/resume and cancellation. See
[evidence and boundaries](docs/architecture/viewer-journey-verification.md).
Real Stripe, Admin upload/transcoding and production gateway acceptance are
separate. Further Catalog performance tuning is deferred at the user's request;
the recorded failed measurements remain open.

## Content and Credits

The development fixture is the unmodified [Sintel official trailer](https://download.blender.org/durian/trailer/sintel_trailer-480p.mp4): **© copyright Blender Foundation | durian.blender.org**, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), under the project's [sharing terms](https://durian.blender.org/sharing/). Source bytes and trailer credits are preserved. The [fixture manifest](infrastructure/docker/sample-seed/sintel-trailer.json) travels with the video; retain its attribution/license/source links in future public presentation. No trademark rights or endorsement are implied. The frontend [Credits page](frontend/src/App.tsx) includes TMDB's required notice and logo.

Payments will operate in sandbox mode only.


## Public Catalog discovery

Catalog resilience now coordinates same-key fills through Redis owner leases, bounds database fallback and returns safe 503 errors on coordination/admission timeout. TMDB jobs use a worker-local circuit breaker and durable jittered retry scheduling. See [verification and operating limits](docs/architecture/catalog-resilience-verification.md); two-process/1,000-request performance acceptance remains open.

The [two-API load report](docs/performance/catalog-load-2026-12-11.md) records failed burst/latency targets and separates connection failures, 503s, cache fills and revision SQL. Reproduce with `python tests/performance/catalog_load.py`; the runner uses disposable local services and retains raw evidence.

The [generator placement diagnosis](docs/performance/catalog-transport-2026-12-11.md) compares paired Windows-host and Docker-network bursts with unchanged services. Reproduce with `python tests/performance/catalog_load.py --skip-build --compare-generators`; transport delivery and API acceptance remain separate measurements.

The [API CPU quota diagnosis](docs/performance/catalog-api-cpu-2026-12-11.md) varies only the live API quota with Docker generation. Two CPUs improved observed latency and the concurrency-50 control, but burst acceptance still failed. Reproduce with `python tests/performance/catalog_load.py --skip-build --compare-api-cpu`.

The [failure classification report](docs/performance/catalog-failure-2026-12-11.md) identifies revision admission as the dominant observed 503 source and Redis access failures as client timeouts. Bounded stage/cause counters and Redis server snapshots now support further diagnosis; performance acceptance remains open.

The [revision batching experiment](docs/performance/catalog-revision-2026-12-11.md) preserves authoritative observations while reducing revision SQL from 4,333 to 870 in the measured workloads. HTTP 503s increased and the control regressed; this is not an accepted performance fix. Profile revision/connection and JVM scheduling waits before further concurrency changes.

The [JFR wait diagnosis](docs/performance/catalog-jfr-2026-12-11.md) captures seconds-long revision monitor-entry waits before the admission clock starts. PostgreSQL revision execution is much shorter; GC pauses and CPU throttling also overlap.

The [admission deadline fix](docs/performance/catalog-admission-2026-12-11.md) now uses timed registration and per-call completion; full backend verification passed with 220 successful tests and ten opt-in skips, including new held-gate regressions. Its unprofiled workload still failed acceptance: 503s increased from 2,690 to 3,141. Separate gate and query-start waiting before another concurrency-policy change.

Home links to recent films and curated collections; `/browse` supports genres and Load more, `/search` supports typo-tolerant title/synopsis search, and film/collection detail is public. Film detail links to authenticated Premium playback. Catalog search vectors and cache revisions update transactionally; public cache successes may remain in clients for 60 seconds. See [verification and limitations](docs/architecture/catalog-search-browse-verification.md).

After packaging the backend, run `.\tests\resilience\Test-CatalogDiscovery.ps1` for isolated HTTP/Postman, rename/unpublish and real Redis outage/recovery checks. The script uses temporary loopback services and needs no configured `.env`.
