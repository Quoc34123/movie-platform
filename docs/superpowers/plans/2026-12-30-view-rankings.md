# Automatic view rankings implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement these tasks inline. Keep the existing linked worktree and preserve unrelated uncommitted changes.

**Goal:** Populate Home Trending and Popular with qualified real views.
**Architecture:** Activity owns qualification and daily view records; a root-package catalog contract supplies published ranking titles and card metadata without a dependency cycle. Home reads one independent public rankings endpoint.
**Tech Stack:** Spring Boot/JDBC/PostgreSQL/Flyway, React/TypeScript, JUnit/MockMvc/Testcontainers, Vitest and Postman CLI.
**Spec:** `docs/superpowers/specs/2026-12-30-view-rankings-design.md` (user approved).

## Global constraints

30 seconds observed playback; FULL only; one profile/top-level title/UTC calendar day; 7 UTC calendar days Trending (10); lifetime MOVIE-only Popular (12). No historical backfill. No raw profile IDs in the public response. Preserve existing authentication/authorization, module dependencies, and unrelated work. Use local verification; no provider calls or email delivery are needed.

## Review focus

Resume/seek must not qualify instantly; repeated checkpoints and starts must not inflate rankings; UTC day changes reset daily credit; hidden titles cannot crowd out valid ranked titles; account deletion must remove attributed views. Tests below cover each.

### Task 1: Qualification and catalog projection

Files: new `catalog/RankingCatalog.java`, `catalog/RankingMovie.java`, `catalog/internal/CatalogRankingCatalog.java`; new `activity/internal/ViewObservation.java`, `QualifiedViews.java`; migration `V27__qualified_views.sql`; modify `WatchProgressStore.java`.

Interfaces: `RankingCatalog.rankingTitle(UUID): Optional<UUID>` and `cards(List<UUID>): List<RankingMovie>`; `QualifiedViews.accepted(UUID profile, UUID movie)` consumes an already accepted authenticated FULL checkpoint; `ViewObservation.advance(double position, Instant now)` returns the next bounded observation.

- [x] Write/run failing observation tests for threshold, resume, rewind, seeks and UTC rollover; compilation failure before new type is expected.
- [x] Implement deterministic observation math and transactional progress hook. Reset the observation baseline on every FULL start. Only the successful increasing-sequence update may call qualification. Daily unique key enforces deduplication; profile deletion removes views.
- [x] Write/run database tests for series projection, daily conflict/deduplication, transactional qualification and deletion. Run existing playback/progress tests and module boundary verification.
- [x] Verify tests pass; keep changes reviewable without auto-committing the user's existing work.

### Task 2: Public ranking read and contract

Files: new `activity/internal/RankingStore.java`, `RankingController.java`, `RankingSecurity.java`; update authoritative OpenAPI; new Postman `home-rankings` saved request.

Interfaces: `GET /api/v1/rankings` returns `{trending: RankingMovie[], popular: RankingMovie[]}` (200, no-store); no parameters or auth required. Safe 503 for unavailable storage. Popular includes MOVIE only. Stable descending count / ascending UUID ties. Filter current publication through bounded catalog lookups while walking ranked candidates until the rail is full.

- [x] Add the OpenAPI operation and saved assertion before implementation.
- [x] Write/run failing MockMvc/database tests for empty anonymous read, differing 7-day/lifetime order, caps, hidden/deleted/episode filtering, stable ties and absence of personal fields.
- [x] Implement the read and public security policy; do not cache through catalog revision state.
- [x] Run API tests, Postman lint and schema syntax checks.

### Task 3: Home integration and Docker verification

Files: `frontend/src/services/catalog.ts`, new `features/home/HomeRankings.tsx` and tests, `HomePage.tsx` and relevant existing fixtures/tests, architecture verification note.

Interfaces: `catalog.rankings(signal)` returns the public ranking arrays. HomeRankings receives the existing card renderer, reads independently, preserves server order, and renders loading/empty/error/retry for each rail. Demo continues to use its fictional feed.

- [x] Write/run failing frontend tests that returned cards replace placeholders, order/series metadata persist, ranking reads fail independently and retry recovers.
- [x] Implement the service and live rails; preserve demo feed and existing watchlist/card behavior.
- [x] Run frontend tests/build/lint and backend regressions. Report unrelated or flaky failures explicitly.
- [x] Request one fresh final code review, address important findings with regression tests, then build/recreate API replicas, worker and web without deleting volumes. Verify health and run saved public API checks against the real Docker deployment.

## Execution notes

Existing isolation: linked worktree `feature-project-setup`, branch `feature/series-tmdb-playback`. User approved implementation; execute inline without another approval step. No new branch or automatic commit of existing uncommitted work.

## Completion record

Tasks 1–3 implemented. Observation6, ranking API9 and playback28 passed; architecture and series resume12 passed. Home/service11 passed; frontend build/lint and saved OpenAPI/Postman lint passed. Broader-suite exceptions and all three deferred review minors are recorded in `docs/architecture/view-rankings-verification.md`.

Final read-only review found no critical/important issue. Backend/web images built; API replicas/web recreated and healthy. Worker did not need recreation because recording is synchronous in API progress transactions. Real public Postman read and headless Edge Home check passed with legitimate empty arrays and no page errors. Temporarily stopped monitoring services were restored to healthy. Existing uncommitted changes remain uncommitted.
