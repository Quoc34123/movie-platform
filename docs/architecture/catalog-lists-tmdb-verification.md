# Catalog lists and TMDB sync verification

Scope: the second Phase 04 slice adds curated list administration and public reads, plus explicit TMDB metadata refresh for an existing movie. The [design](../superpowers/specs/2026-12-05-catalog-lists-tmdb-design.md), [implementation plan](../superpowers/plans/2026-12-05-catalog-lists-tmdb.md), and [OpenAPI contract](../../backend/src/main/resources/static/api/v1/openapi.json) define the intended behavior.

Flyway V7 adds Catalog-owned list and membership tables and a per-movie sync generation. List replacement changes metadata and ordered membership in one transaction. Public list pages include published lists only; public detail reads currently published member movies, so unpublishing a movie removes it from the list response. Public successes use `Cache-Control: public, max-age=60`; admin and error responses use `no-store`. As with Catalog core, shared caches may serve a previous public response for up to 60 seconds.

The API enqueues `catalog.tmdb-sync` jobs containing movie UUID, TMDB ID and generation, without a token. Only the worker reads `MOVIE_TMDB_TOKEN` and calls TMDB. It limits connection to 2 seconds, response to 5 seconds and response body to 128 KiB; validates the full payload before updating title, overview and release year. Publication, genres and local playback rights remain editor-controlled. Later refresh requests or admin movie edits fence older jobs. A failed fetch or invalid payload leaves the previous movie fields intact. The existing durable queue handles bounded retries.

## Reproduce

From the repository root:

```powershell
cd backend
.\mvnw.cmd -B -q test
cd ..
postman spec lint backend/src/main/resources/static/api/v1/openapi.json --issueType=syntax --no-report-events
postman collection lint postman/collections/catalog-lists-tmdb -f warning
```

The backend suite uses Testcontainers for PostgreSQL and Redis. `CatalogListApiTests` covers role/CSRF checks, publication filtering, cursor visibility, duplicate slug/member IDs, rollback and concurrent replacement. `CatalogTmdbSyncTests` covers enqueue, invalid input, generation fencing, editorial fields and repeated failed upstream attempts. `CatalogTmdbClientTests` uses a local HTTP server for bearer authentication, invalid/non-success/oversized responses, slow body timeout and missing token. These are simulated upstream checks, not a call to TMDB.

When a local Compose stack is configured and running, run the four saved requests through Nginx:

```powershell
postman collection run postman/collections/catalog-lists-tmdb -e postman/environments/local.environment.yaml --no-report-events
```

The collection checks a bounded public page, safe 404, anonymous admin denial and CSRF denial of TMDB enqueue. It deliberately requires no admin account or TMDB credential. Authenticated list writes and successful enqueue are verified by the backend integration suite.

## Evidence and limits

On 2026-12-05, the final backend suite passed 94 tests across 21 suites with zero failures, errors or skips. Frontend lint, all nine frontend tests and production build passed. The OpenAPI syntax check and four-request collection lint passed with zero issues. A proxy run was unavailable locally: Compose requires `POSTGRES_PASSWORD` and this workspace has no configured `.env`; port 8080 was closed. The saved collection has not been counted as an executed live proxy check. No credentialed TMDB call was made, so live TMDB success is unverified.

The frontend now has a `/credits` page linked from its footer with the required TMDB notice and an unmodified approved blue logo, under [TMDB's attribution terms](https://developer.themoviedb.org/docs/faq). The logo file was copied from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Tmdb.new.logo.svg), which identifies the original TMDB asset and author Travis Bell and lists [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); the logo has not been altered. The current frontend has no catalog data presentation. This slice does not include Redis cache invalidation, search, frontend catalog browse or a TMDB credentialed deployment.
