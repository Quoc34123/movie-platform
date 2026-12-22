# Technical development roadmap

Source: the user's **Movie Streaming Platform — Technical Development Plan v1.0**, dated 2026-12-03, supplied in the development conversation on 2026-12-04. This is the repository's implementation checklist; it does not replace the original requirements document, which has not been supplied. A1–A12 and B1–B9 take priority over bonus features. The proposed sixteen weeks are not a delivery commitment.

## Constraints

- Public portfolio, English UI/API errors, legal content with Blender/TMDB attribution, sandbox payments only.
- Java 21/Spring Boot modular monolith, seven business modules, two API processes and a separate non-web worker sharing one artifact. PostgreSQL is authoritative; Redis is auxiliary.
- React/TypeScript/Vite, React Router, CSS Modules, Lucide, HLS/hls.js, FFmpeg, R2 (MinIO locally), Docker Compose, GitHub Actions, Cloudflare.
- Target host: 4 CPU / 8 GB RAM. No Kubernetes, microservices, viewer uploads, real payments or DRM claims.
- Module root contracts only; internals own their tables; UUID references, Flyway, explicit transactions and keyset pagination.
- Existing [architecture policies](architecture/foundation.md) refine the original roadmap: private edge authorization, fail-closed device enforcement, explicit progress RPO, at-least-once jobs and stale-worker fencing.
- Done requires reproducible evidence. Performance values are targets until measured.

Current priority (2026-12-11, explicit user instruction): defer further Catalog
performance tuning and finish functional product acceptance. Existing failed
measurements remain recorded; deferral does not satisfy Phase 07 targets.

Local Phase 05/06 acceptance update (2026-12-12): the [acceptance
record](architecture/phase-05-06-local-verification.md) covers actual Admin uploads,
FFmpeg outputs, browser playback/renewal/progress/deletion and saved API assertions.
The later [real Stripe test-mode check](architecture/billing-sandbox-verification.md)
confirmed hosted checkout, provider-delivered events, Premium projection and
period-end cancellation. Remaining provider scenarios and actual provider cleanup
keep Phase 05 open; simulation never satisfies those requirements.

## Phase 01 — Research and system design

- [ ] Fourteen ADRs D1–D14, with alternatives, rationale and revision triggers. The source defining the fourteen decision subjects has not been supplied; do not invent those IDs.
- [ ] Reviewed ERD: ownership, constraints, indexes, transactions and UUID references.
- [ ] Reviewed business REST/OpenAPI contracts and auth/payment/upload/playback/cache/job flows.
- [ ] Wireframes, failure/recovery table, verified sandbox accounts and provider limits.
- [x] Initial runtime/module/job ADR and architecture policy (a subset of Phase 01).

## Phase 02 — Project foundation

- [x] Monorepo, React/Vite, Java 21, PostgreSQL/Redis/Flyway.
- [x] Local Compose with two APIs, non-web worker, PostgreSQL, Redis, MinIO, Nginx and Mailpit.
- [x] CI frontend lint/build, backend tests/build and enforced module boundaries.
- [x] Durable job queue, retry/lease/heartbeat/fencing tests and repeatable sample-job seed.
- [x] Common English API errors and versioned OpenAPI foundation contract (verified API tests; proxy smoke evidence is a separate gate).
- [x] JSON logging with request IDs; private health/metrics and local monitoring (isolated runtime verified).
- [x] CI secret, dependency and image scan gates configured; local gates passed with saved evidence.
- [x] Remote GitHub Actions evidence for the API/operations/runtime/security slice ([PR #3](https://github.com/Quoc34123/movie-platform/pull/3)).
- [x] Private legal sample video and movie/rights manifest, one-command seed and repeat/failure checks. This is a portable Catalog/Media fixture; business-table ingestion remains future module work. See [sample evidence](architecture/legal-sample-seed-verification.md).

Acceptance: one-command local startup/seed, CI evidence and a failing architecture check for illegal module access. This phase is not fully accepted merely because the architecture-foundation plan is complete.

## Phase 03 — Identity and authentication

- [x] Prerequisite account/profile data foundation: atomic viewer + first profile, BCrypt, CLI-only admin provisioning, owned profile facade and PostgreSQL concurrency rules. See [Identity evidence](architecture/identity-foundation-verification.md).

- [x] Backend register/login/logout; BCrypt; Viewer/Admin; CLI-only admin creation.
- [x] About ten-minute JWT access tokens; HttpOnly refresh cookies, rotation/reuse detection, logout all devices and CSRF protection, including bearer logout-all. See [auth evidence and boundaries](architecture/identity-auth-verification.md).
- [x] Shared Redis IP/account rate limits and generic registration/login errors; account plus first profile in one transaction. Timing protection remains bonus scope.
- [x] Backend queued email verification/resend (24 hours), forgot/reset (30 minutes); hashed one-use tokens and encrypted reference-only delivery; password reset atomically revokes sessions. SMTP retry/duplicate limits and evidence in [email verification record](architecture/identity-email-verification.md). Production provider and frontend screens remain separate work.
- [x] Backend profile CRUD with JWT ownership and minimum one/maximum three; ten concurrent creates from two profiles allow exactly one success. See [profile API verification](architecture/identity-profile-api-verification.md). Frontend profile screens remain separate work.
- [x] Login, Register, Verify, Reset, Profile and Settings frontend, including CSRF/refresh and fragment-token handling; see [frontend verification](architecture/identity-frontend-verification.md). Backend expiry/reuse/escalation/rate-limit/email-failure evidence remains in the linked Identity records above.

## Phase 04 — Catalog and search

- [x] Catalog core slice: transactional movie/genre tables, admin CRUD, published public reads, role/CSRF checks, cache headers and bounded keyset pages. See [verification record](architecture/catalog-core-verification.md).
- [x] Curated list CRUD and published reads; bounded TMDB refresh jobs retaining last good data on failure. See [verification record](architecture/catalog-lists-tmdb-verification.md). Live TMDB access is not verified.
- [x] Home/browse/detail/search; cache aside, TTL jitter, negative caching/invalidation and correct public/private cache headers.
- [x] PostgreSQL FTS/pg_trgm; search projection updates in the same transaction; keyset pagination; no raw TMDB HTML.
- [x] Tests: `intersteller` finds `Interstellar`, rename searchable immediately, TMDB failure preserves data. Search/cache/UI and packaged API Redis outage/recovery evidence: [verification record](architecture/catalog-search-browse-verification.md). Phase 07 performance targets remain unmeasured.

## Phase 05 — Media and billing

- [x] Expiring admin upload grants; size/object verification; abandoned upload cleanup after 24 hours. Private MP4 input foundation and evidence: [verification record](architecture/media-upload-verification.md).
- [x] Input asset states pending_upload to uploaded or abandoned, with durable cleanup retries and daily reconciliation for late uploads. Uploaded does not mean playable.
- [x] Asset states: pending_upload → uploaded → processing → ready/failed; abandoned for expired uploads.
- [x] Non-root FFmpeg worker with time/memory bounds, adaptive HLS through 1080p, cleanup/idempotent retries; ready/playable publication in one transaction. See [HLS verification and operating limits](architecture/media-hls-verification.md).
- [x] Local private delivery: Admin preview playlists/segments require authorization before every cache hit; originals have no delivery route and anonymous direct origin is denied. Two-API/MinIO/Nginx outage and warm-cache evidence: [verification record](architecture/media-private-delivery-verification.md). Viewer entitlement grants remain Phase 06; Cloudflare/R2 deployment remains Phase 08.
- [ ] Sandbox hosted checkout, conspicuous test banner, signed webhook, durable event/job deduplication, subscriptions and cancel-at-period-end.
  - Local implementation and acceptance complete: Pricing/Subscription UI, test-only Stripe client, signed inbox/jobs, deduplicated replay, fenced membership, period-end cancellation and account-deletion closure. Real Stripe test-mode hosted checkout, signed event delivery, Premium projection and period-end cancellation now have [provider evidence](architecture/billing-sandbox-verification.md). Failed payment, duplicate/out-of-order real delivery, test-clock expiry and actual provider cleanup remain open.
- [x] Admin Upload, Pricing and Subscription UI implemented. Admin upload/recovery, asset lookup and expiring private HLS preview: [verification record](architecture/media-admin-upload-verification.md).
- [x] Browser acceptance for upload through ready HLS preview and real sandbox checkout/cancellation.
  - Separate FULL/TRAILER MP4s were uploaded through Admin studio, processed by the actual non-root FFmpeg worker, recovered after reload and decoded in private previews. Actual Stripe hosted test checkout and cancellation also passed; remaining provider scenarios in [Billing evidence](architecture/billing-sandbox-verification.md) keep overall Phase 05 acceptance open.

## Phase 06 — Playback and activity

- [x] My List per owned profile; profile removal transactionally removes its saved films, including concurrent save/delete and rollback coverage. See [verification record](architecture/activity-my-list-verification.md).
- [x] Continue Watching per owned profile; connect progress and resume to authorized playback.
  - Local browser acceptance verifies decoded private video, persisted progress, Stop, resume, two owned profiles, foreign-profile denial, stale epoch rejection and completed-film removal. The later [Phase 05/06 acceptance](architecture/phase-05-06-local-verification.md) also covers a replaced tab writer, abrupt-close acknowledged history, transactional rollback and profile-deletion/checkpoint races. Dependency outage/load acceptance remains Phase 07.
- [x] Server checks verified email, entitlement, ownership and playable status; Free viewers get trailers only.
  - Premium gates, revocable 120-second sessions and PostgreSQL two-device enforcement are implemented. Verified Free viewers decode a separately Admin-uploaded trailer and are denied FULL. Real runtime tests cover mode/kind binding, live revocation, renewal, foreign resources and trailer progress isolation. See [current acceptance](architecture/phase-05-06-local-verification.md), [playback evidence](architecture/playback-sessions-verification.md) and [trailer scope](architecture/free-trailers-verification.md).
- [x] Adaptive hls.js, progress every ten seconds, latest-position resume and short-lived playback sessions.
  - Shared native HLS/hls.js player, actual sixty-second renewal without position reset, nominal ten-second periodic saves, bounded backward seek/resume, distinct final checkpoint before route close and acknowledged history after abrupt tab closure passed locally. Backend tests cover ordering/epoch conflicts and deletion races. Redis write-behind and throughput remain Phase 07; acknowledged writes currently commit directly to PostgreSQL.
- [x] Account deletion/revocation/provider cancellation workflow and privacy page.
  - Password-confirmed deletion/Privacy UI, immediate live token/media revocation, atomic profile/activity/session removal, rollback and mutation races, retryable cleanup, late-response/event fencing and actual worker closure against the Stripe stand-in now have runtime evidence. Fixed a browser race that redirected accepted deletion to Login instead of its receipt; regression and real journey pass. Actual Stripe closure remains unverified under the Phase 05 provider gate. Ambiguous creation still requires conservative operator recovery; see [local acceptance](architecture/phase-05-06-local-verification.md) and [operating limits](architecture/account-deletion-verification.md).
- [ ] E2E register → verify → sandbox upgrade → play → leave → resume; cross-profile and Free/full denial tests.
  - The local variant passes with real uploads/FFmpeg, API/worker/email/storage, simulated Stripe, decoded Free/Premium video, periodic saves/renewal, active departure/resume, profile/tab isolation and deletion. All 27 saved requests/34 assertions pass. This combined E2E requirement remains open only for actual Stripe hosted checkout/event delivery; see [current acceptance](architecture/phase-05-06-local-verification.md).

## Phase 07 — Advanced and testing

- [ ] Same-key distributed stampede coordination: 1,000 misses across both APIs cause one database query; TMDB breaker/backoff/jitter.
  - Owner-fenced Redis fills, bounded database fallback and worker-local TMDB breaker/durable jittered retry implemented in the Catalog resilience slice. The one-load target distinguishes payload loads from revision SQL; two-process/1,000-request performance acceptance remains open. See [behavior, evidence and limits](architecture/catalog-resilience-verification.md).
  - Two real API processes were measured with four 1,000-attempt workloads. The burst and latency targets failed: connection loss before the proxy, safe 503s, repeated fills and API CPU throttling were observed; the concurrency-50 control delivered all 1,000 requests but still returned 13 errors. See the [measured report](performance/catalog-load-2026-12-11.md). This item remains unaccepted.
  - A paired host/Docker/Docker/host diagnosis removed transport errors in both Docker-network bursts, but 945–954 of 1,000 requests still returned safe 503s and repeated fills remained. API CPU throttling and Redis-client failures need isolation; see the [placement diagnosis](performance/catalog-transport-2026-12-11.md). Performance acceptance remains open.
  - The [live CPU quota diagnosis](performance/catalog-api-cpu-2026-12-11.md) held JVMs and dependencies fixed while comparing 1/2/2/1 CPUs per API. Doubling quota improved observed latency/control results but still returned 860–955 safe 503s per cold burst. Redis cause/admission-stage classification remains next; quota alone is not an accepted fix.
  - [Failure classification](performance/catalog-failure-2026-12-11.md) measured 2,479 of 2,580 observed 503s at revision admission; all 882 Redis error events were client timeouts. Server command statistics did not show new errors.
  - [Authoritative revision batching](performance/catalog-revision-2026-12-11.md) reduced measured revision SQL from 4,333 to 870, but HTTP 503s increased to 2,690 and the concurrency-50 control regressed. Freshness and bounded waiting tests pass; performance acceptance remains failed. Next: profile query/connection and JVM scheduling waits before another concurrency-policy change.
  - [JFR wait diagnosis](performance/catalog-jfr-2026-12-11.md) recorded registration monitor waits before the admission clock starts, including a 15.405-second entry event. SQL execution is shorter; GC/throttling and profiler overhead confound exact attribution. Next: deterministic contended-registration regression and deadline-aware admission/completion design, then unprofiled measurement. Acceptance remains failed.
  - [Deadline-aware revision admission](performance/catalog-admission-2026-12-11.md) fixes held-gate registration/interruption and independent completion/cleanup, verified by 230 backend tests (ten existing skips). Unprofiled 503s increased from 2,690 to 3,141, including 967 revision-admission rejections on a primed movie key. Performance acceptance remains failed; distinguish gate wait from query-start wait before another concurrency change.
- [ ] Worker crash/claim/idempotent-output tests; complete auth/profile concurrency checks.
- [ ] Ordered Redis progress write-behind, explicit outage RPO; atomic two-device limit with expiring sessions and entitlement rechecks.
- [ ] Webhook deduplication, out-of-order handling, durable fast acknowledgement and retries.
- [ ] Keyset pagination/security tests/dashboards/alerts and representative k6 measurements.
- [ ] Measure progress 5,000 writes/s with p95 < 50 ms and homepage p95 < 100 ms/cache hit > 95%; document unachieved targets.

## Phase 08 — Production and handover

Preparation on 2026-12-19: the [handover package](production/handover.md) provides a TLS Compose overlay, fail-closed preflight, backup/restore tools, six alert rules, CI configuration checks and external load script. These are locally validated artifacts, not remote acceptance. No production host/domain or off-host bucket has been provided; API 503 and Phase 07 performance failures remain open.

- [ ] HTTPS deployment with two APIs, private operational endpoints and GitHub Actions.
- [ ] Nightly off-host PostgreSQL backup, seven-day retention, actual restore evidence and operational/budget alerts.
- [ ] External load generator; controlled Cloudflare bypass; host/dataset/duration/concurrency/error/throughput/p95 evidence and before/after results.
- [ ] README evidence links/credits/sandbox guide/single-host limits; estimate 1M users and 50k concurrent viewers with bottlenecks and extraction triggers.

## Deferred bonus scope

Only after mandatory acceptance: B10 HLS AES-128 (not a replacement for private delivery); B11 CAPTCHA/timing; B12 extra FFmpeg sandboxing; B13 separate outbox; B14 general request idempotency; B15 automated fault injection; B16 tracing; B17 SLO budget; B18 zero-downtime deployment; B19 recommendations; B20 payment reconciliation; ZAP baseline.

Required failures still need evidence even when full CI fault automation is deferred: TMDB/Redis/worker/FFmpeg/API/email/payment failure. Resolve webhook-loss acceptance and the original D7/B10 encryption conflict before claiming those criteria.
