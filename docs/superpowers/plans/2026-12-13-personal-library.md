# Personal library implementation plan

**Goal:** Deliver profile-owned Watchlist, Continue Watching and Watch History using the existing cinematic design system.
**Architecture:** Keep React Router, IdentityClient, shared UI and ordered playback checkpoints. Add only missing activity read/delete operations to Spring/JDBC. No new dependencies.
**Spec:** User's personal movie library request in this session.

## Contract and decisions

- Watchlist stays on existing `/my-list` APIs, cursor pagination. All current content is movies; TV filtering is visibly unavailable until series exist.
- `GET /profiles/{profileId}/watch-history?limit=20&before=...`: all published films with positive recorded progress, including completed/hidden continue entries. Returns existing ContinuePage shape. Latest checkpoint per movie, not fabricated individual viewing sessions.
- `DELETE /profiles/{profileId}/continue-watching/{movieId}`: hide only; preserve checkpoint/history. A subsequent valid playback checkpoint restores visibility.
- `DELETE /profiles/{profileId}/watch-history/{movieId}`: delete checkpoint/history; an active old writer cannot recreate it. Starting playback again creates a new binding.
- `DELETE /profiles/{profileId}/watch-history`: clear all checkpoints owned by that profile. Confirm in UI; not other profiles or watchlist.
- Same authentication, ownership masking, CSRF and no-store guarantees as existing activity endpoints; idempotent deletes return 204.
- Client search/sort/date/completion filters apply to loaded pages and disclose this. Load more remains available even when current filters match no items.
- Optimistic removals preserve original order on failure; one mutation at a time per mounted profile; suppress stale profile responses. Clearing history is pessimistic with confirmation.
- No invented artwork, episodes, view counts or watch durations. Position is explicitly playback position, not total elapsed watching time.

## Tasks

- [x] Add API contract, migration, security/ownership/pagination/removal integration tests; run red then implement missing activity operations.
- [x] Build shared library shell, cards, loading/error/empty/notification states and safe paginated profile data hook; integrate three routes and navigation.
- [x] Add UI tests for isolation, rollback, filtering and confirmation. Run lint, type/build, relevant existing tests, backend tests, saved Postman checks and desktop/mobile browser checks.
- [x] Record verification and limitations in feature README and final response.

## Verification

- Frontend: 22 relevant tests passed across activity/movie-detail; serial execution with a 15-second per-test budget on the memory-constrained local machine. TypeScript, Vite production build and complete ESLint passed. Existing lazy HLS chunk size advisory remains.
- Backend: all 15 LibraryApiTests passed with real PostgreSQL/Redis Testcontainers. Covers existing My List behavior plus new history, hidden continue entries, foreign profile denial, pagination, CSRF, idempotence and old-writer rejection.
- Postman: collection lint (11 requests), OpenAPI syntax lint and 19/19 assertions against the real local stack passed. Initial attempts hit pre-controller auth 503s during cold Redis/JVM initialization under memory pressure; the successful run followed both APIs becoming ready and warmed. No auth/business logic was changed to bypass this.
- Edge browser: all library interactions, rollback, profile selection, progress, hide/history separation, confirmations, expired-session redirect and 1024/768/390px overflow checks passed using mocked API records. Screenshots under `.artifacts/library/` reviewed on desktop/mobile.
- Fresh-context review found profile context missing from detail links and lost keyboard focus after removals. Both fixed and covered by regression tests. No other concrete issues reported.
- Both local API replicas restored and healthy. No existing account, billing, media or catalog records removed by this work. Postman uses isolated runtime-generated test accounts.
