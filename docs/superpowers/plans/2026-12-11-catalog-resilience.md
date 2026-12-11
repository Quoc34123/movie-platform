# Catalog Resilience Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline. One fresh final review; no implementation delegation.

**Goal:** Coordinate public Catalog fills across APIs and protect TMDB jobs from provider outages.
**Architecture:** Revision-qualified Redis owner leases, bounded local database admission, worker-local breaker, fenced durable retry/defer signals.
**Tech Stack:** Existing Java 21, Spring JDBC/Redis, PostgreSQL, JUnit/Testcontainers, Postman CLI. No new dependencies.
**Spec:** `docs/superpowers/specs/2026-12-11-catalog-resilience-design.md` (user approved continuation).

## Global constraints

English errors; module root contracts only; preserve transactions, revision invalidation, job claim fencing and bounded provider attempts. No push/PR/merge. Tests are authorized as necessary verification in this turn; previous plans' copied session restrictions do not apply. Existing linked worktree; branch `feature/catalog-resilience`, base `2cf9600`.

## Review focus

Stale Redis owners cannot publish/release; revision changes cannot return an obsolete fill; overload cannot silently bypass admission; breaker callbacks cannot override newer generations; breaker skips preserve the final available provider attempt.

## Task 1: Fenced retry and defer

Files: jobs root `JobRetry`, `JobDeferred`; internal `JobWorker`, `JobStore`; `JobQueueIntegrationTests`, new `JobWorkerTests`.
Produces: typed runtime signals with `Duration delay()`, store `defer(ClaimedJob, Duration)`.

- [x] Write failing final-attempt defer/stale-claim tests and worker routing tests. Run targeted Maven tests; expect missing behavior.
- [x] Implement validated delays (positive, <=15 minutes), fenced defer that decrements the claimed attempt, worker retry/defer handling; ordinary failures retain fixed delay.
- [x] Run targeted tests; expect green, existing queue tests unchanged.

## Task 2: TMDB circuit breaking and scheduling

Files: new `CatalogTmdbBreaker`, `CatalogTmdbFailure`, `CatalogTmdbRetry`; existing client/handler; new breaker/retry tests, extend client tests.
Consumes Task 1 root signals. Produces generation-fenced worker-local admission and typed HTTP failure classification.

- [x] Write failing deterministic tests: fifth transient opens; single half-open probe; stale callback ignored; nontransient clears; 429 Retry-After numeric/date/invalid bounds; retry delay capped and attempt-based.
- [x] Run targeted tests; expect missing behavior, then implement breaker (five/30 seconds), client classification, handler single fetch + durable retry/defer.
- [x] Run client/breaker/retry and existing sync tests; expect green and last-good data retained.

## Task 3: Distributed cache fills and bounded fallback

Files: existing `CatalogPublicCache`; new `CatalogCacheCoordination`; cache integration tests; OpenAPI public Catalog responses.
Interfaces: keep existing cache constructors/read methods compatible. Internal coordinator owns admission and statement deadline context; Redis scripts compare tokens for publication/release.

- [x] Add 503/no-store documentation before implementation. Add failing tests for two cache instances sharing one cold key (positive/404), Redis fallback capacity, revision-race reload, corrupt JSON, stale-owner publish/release, bounded waiter rejection.
- [x] Run cache tests; expect duplicate loads/unbounded fallback or old revision result.
- [x] Implement 10-second leases, 2-second wait, 3-second coordination deadline, 25–75 ms polling, 8 load/16 revision permits with 100 ms admission. Scope one-second JDBC deadlines to cache SQL without holding a connection during waits; preserve transactional bypass.
- [x] Run cache/API/queue targeted regression tests. Run full backend suite, production packaging and OpenAPI syntax lint. Report infrastructure or baseline failures explicitly.

## Task 4: Evidence and review

- [x] Record metrics (payload fills, wait/rejection/outage, TMDB breaker/retry) without per-key labels. Verify positive and negative cold-key load counts with real PostgreSQL/Redis; do not call two instances a two-process load acceptance.
- [x] Update README/roadmap and verification guide; keep 1,000-request two-process and live TMDB acceptance open unless measured.
- [x] Fresh read-only whole-change review. Fix important findings and recheck relevant tests.
- [x] `git diff --check`, inspect final changes, commit locally and report checks/limits.

Results: final backend verify 211 tests / 201 executed / 10 existing opt-in skips / zero failures or errors; executable packaging, OpenAPI/collection lint and packaged Postman contention/Redis-recovery smoke passed. Two Important review findings reproduced RED and fixed GREEN before the final suite. Minor sub-millisecond delay-contract inconsistency deferred; current caller uses milliseconds. No two-process load or live TMDB acceptance claim. See the verification guide for reproduction and limits.
