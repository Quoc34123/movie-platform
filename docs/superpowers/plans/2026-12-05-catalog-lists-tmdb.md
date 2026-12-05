# Catalog Lists and TMDB Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add curated list CRUD and public reads, then bounded TMDB refresh jobs that preserve the last good movie data on failure.

**Architecture:** Catalog owns its lists and sync generations in PostgreSQL. Admin operations use existing bearer/CSRF policy; public reads reveal only published lists and movies. The API enqueues reference-only durable jobs; a worker fetches and validates TMDB details before a conditional database update.

**Tech Stack:** Java 21, Spring Boot 4, PostgreSQL/Flyway, JDBC, durable jobs, Testcontainers, OpenAPI 3.1, Postman CLI.

**Spec:** [Catalog lists and TMDB sync design](../specs/2026-12-05-catalog-lists-tmdb-design.md)

## Global Constraints

- Keep Catalog tables private to Catalog and UUID references at module boundaries.
- Keep existing movie publication, genre membership and legal content rights under local editorial control.
- Use English problem responses, `no-store` for admin and errors, and `public, max-age=60` for public successes.
- Job payloads contain no credentials; worker retries and updates are bounded and idempotent. TMDB HTTP uses 2-second connection, 5-second response and 128 KiB body limits.
- Do not claim live TMDB verification without a credentialed run.

## Review Focus

- A list containing a draft movie must not expose that movie, even after a later unpublish.
- Concurrent list edits must not leave mixed metadata and membership.
- Stale sync jobs must not overwrite a newer refresh or admin edit.
- Malformed, oversized and non-success upstream responses must retain the previous movie fields.
- Missing TMDB credentials must not leak through API responses or logs.

### Task 1: Curated list contract and persistence

**Files:** `backend/src/main/resources/db/migration/V7__catalog_lists_tmdb_sync.sql`, `backend/src/main/java/com/movieplatform/catalog/internal/CatalogListStore.java`, `CatalogListController.java`, `CatalogListModels.java`, `CatalogSecurity.java`, `backend/src/main/resources/static/api/v1/openapi.json`, `backend/src/test/java/com/movieplatform/catalog/internal/CatalogListApiTests.java`.

**Interfaces:** Produces `CatalogListStore` with public/admin page, detail, create, replace and delete operations and `CatalogListController` routes under `/api/v1/lists` and `/api/v1/admin/lists`. Consumes existing Catalog movie IDs and security/error policy.

- [x] Write integration tests for admin/VIEWER/anonymous access, CSRF, publication filtering, stable keyset pages, duplicate slug, invalid/missing/duplicate movie references, concurrent replacement and rollback.
- [x] Run `mvn -B -q -Dtest=CatalogListApiTests test` and verify the new route assertions fail because list routes/tables do not exist.
- [x] Add Flyway constraints/indexes, Catalog-local store and controller, and OpenAPI list schemas/routes.
- [x] Run `mvn -B -q -Dtest=CatalogListApiTests test` and `mvn -B -q test`; expect zero failures and compare actual status, body and headers with the design.
- [x] Commit contract, migration, code and tests.

### Task 2: Bounded TMDB refresh

**Files:** `backend/src/main/java/com/movieplatform/catalog/internal/CatalogTmdbSync.java`, `CatalogTmdbClient.java`, `CatalogTmdbJobHandler.java`, `CatalogController.java`, `CatalogStore.java`, `backend/src/main/resources/static/api/v1/openapi.json`, `backend/src/test/java/com/movieplatform/catalog/internal/CatalogTmdbSyncTests.java`, worker configuration.

**Interfaces:** Consumes the Task 1 `sync_generation` column and existing `JobQueue`/`JobHandler`; produces `POST /api/v1/admin/movies/{id}/tmdb-sync` and worker handler `catalog.tmdb-sync`.

- [x] Write failing API/worker tests for access control, enqueue, success mapping, retries, missing token, invalid/oversized payload, unchanged movie on failure, repeated request and stale-generation fencing.
- [x] Run `mvn -B -q -Dtest=CatalogTmdbSyncTests test` and verify assertions fail for absent behavior.
- [x] Implement transactional enqueue, bounded HTTP client, payload validation, worker handler and generation-guarded update. Update OpenAPI and worker environment documentation.
- [x] Run `mvn -B -q -Dtest=CatalogTmdbSyncTests test` and `mvn -B -q test`; expect zero failures, including local HTTP stand-in cases for upstream failures.
- [x] Commit contract, code, configuration and tests.

### Task 3: Saved requests and evidence

**Files:** `postman/collections/catalog-lists-tmdb/*`, `docs/architecture/catalog-lists-tmdb-verification.md`, `docs/roadmap.md`, `README.md`.

**Interfaces:** Consumes Task 1-2 routes and schemas; produces repeatable Postman assertions and an explicit verification record.

- [x] Save public/admin list and TMDB enqueue requests with status, cache and access assertions; lint collection and OpenAPI.
- [x] Run the relevant proxy collection when local services are available; record local, simulated and live TMDB evidence separately. Local proxy was unavailable; see the verification record.
- [x] Update roadmap and README to mark only verified scope complete.
- [x] Run final backend/frontend checks and review branch diff; commit documentation and collection.
