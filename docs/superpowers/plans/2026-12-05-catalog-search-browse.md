# Catalog search and browse Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement task-by-task.

**Goal:** Finish the remaining Phase 04 Catalog search/cache/browse slice.
**Architecture:** Catalog-owned generated search projection and revision-keyed Redis public reads; React public routes consume existing movie/list schemas.
**Tech Stack:** Java 21, Spring JDBC, PostgreSQL 17, Redis, React/TypeScript/Vite.
**Spec:** `docs/superpowers/specs/2026-12-05-catalog-search-browse-design.md`

## Global Constraints

English UI/errors; no raw HTML; published data only; keyset pages 1–50; search 2–120 code points; no new runtime dependencies. Preserve Identity/admin behavior and module ownership. Public HTTP cache max-age=60; errors/admin no-store.

## Review Focus

- Cached misses become visible after create/publish and worker metadata changes.
- An old in-flight cache fill cannot replace new revision data.
- Search or genre changes during pagination cannot append old results.
- A failed Catalog write cannot advance committed revision/search state.
- Redis outage/corrupt entries cannot expose unpublished or stale server data.

### Task 1: Search and public genre contract

Files: OpenAPI; new `CatalogSearchApiTests.java`; V8 migration; `CatalogStore.java`, `CatalogController.java`, `CatalogSecurity.java`.
Interfaces: `CatalogStore.search(String,int,UUID): MoviePage`; `movies(boolean,int,UUID,UUID): MoviePage`; existing genres(int,UUID).
- [x] Update additive OpenAPI paths/parameters before implementation.
- [x] Write tests asserting intersteller matches Interstellar; synopsis FTS; drafts excluded; rename/rollback/TMDB immediately reflected; invalid bounds/hidden cursors; same-time keysets; genre filtering.
- [x] Run `./mvnw.cmd -B -q -Dtest=CatalogSearchApiTests test`: expect failures for missing routes/filtering.
- [x] Add generated vector and GIN indexes, parameterized matching and public routes; rerun targeted tests: expect pass.
- [x] Commit `feat(catalog): add transactional full text and typo search`.

### Task 2: Shared public cache

Files: V8 revision triggers; `CatalogPublicCache.java`; public controllers; `CatalogPublicCacheTests.java`.
Interfaces: `read(String,Class<T>,Supplier<T>): T`, `read(String,JavaType,Supplier<T>): T` returns cached public DTO, caches only 404 errors.
- [x] Write tests for hit supplier avoidance, positive/negative TTL ranges, invalidation after writes, rollback, old fill, malformed cache and unavailable Redis fallback.
- [x] Run targeted cache tests: expect missing cache implementation failure.
- [x] Implement shared Redis cache with DB revision namespace and best effort Redis access. Route all public reads through it; admin reads bypass it.
- [x] Run cache and Catalog suites: expect pass; commit `feat(catalog): cache public reads with transactional invalidation`.

### Task 3: Public Catalog frontend

Files: `frontend/src/services/catalog.ts`; `features/catalog/CatalogPages.tsx`, CSS and tests; `App.tsx`.
Interfaces: typed catalog movies/search/genres/lists/list/movie fetch functions, with AbortSignal support.
- [x] Write failing component/service tests: home discovery; browse genre/pages; search form and results; detail/missing/error/retry; safe HTML text; stale response handling.
- [x] Run `npm test -- --run`: expect missing frontend behavior.
- [x] Implement public routes `/`, `/browse`, `/search`, `/movies/:id`, `/lists/:slug` and responsive styling using existing UI language.
- [x] Run frontend tests/lint/build: expect pass; commit `feat(frontend): add public catalog discovery and search`.

### Task 4: Verification and delivery

Files: Postman saved requests; verification record; roadmap; README.
- [x] Run full backend suite; frontend test/lint/build; OpenAPI and saved collection lint. Record actual results and live limits.
- [x] Fresh whole-branch review against spec; fix material findings with regression tests.
- [x] Mark verified roadmap items; commit, push feature branch and open PR into develop, consistent with user's delivery requests.

Execution completed 2026-12-05. Final results: 109 backend tests / 23 suites; 17 frontend tests plus lint/build; OpenAPI and saved-request lint clean; packaged API smoke including real Redis outage/recovery passed. Fresh review findings were reproduced and fixed; details in the verification record.
