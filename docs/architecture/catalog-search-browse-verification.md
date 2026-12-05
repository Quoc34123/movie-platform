# Catalog discovery verification

This completes the remaining Phase 04 Catalog slice in the [roadmap](../roadmap.md), following the [design](../superpowers/specs/2026-12-05-catalog-search-browse-design.md) and [implementation plan](../superpowers/plans/2026-12-05-catalog-search-browse.md).

## Behavior

Visitors can browse `/`, `/browse`, `/search`, `/movies/:id` and `/lists/:slug` without signing in. Genre and search filters live in the URL. Loading, empty, missing and retry states are present. Superseded requests are aborted and pagination is reset on filter changes. All metadata is React text, never raw HTML. Existing Identity and Credits pages remain available; playback is later work.

`GET /api/v1/search` accepts a trimmed 2–120 code point `q`, `limit` 1–50 and an optional published/matching `before` movie UUID. It combines `simple` PostgreSQL full text search over title/synopsis with indexed trigram title matching. Results use newest-first `(created_at,id)` keysets rather than relevance ordering. `GET /api/v1/genres` exposes alphabetic keysets; public movies also accept a UUID `genre` filter. Existing query/response contracts remain compatible.

V8 adds a stored generated search vector and partial GIN indexes. Admin movie edits and worker TMDB metadata application therefore update the searchable projection in their own transaction. Rollback leaves both prior metadata and projection intact.

## Cache guarantees and limits

Public DTOs use shared Redis cache aside. Positive TTL is randomized to 48–72 seconds and 404 entries to 8–12 seconds. Validation errors and admin/session responses are not cached. Keys use a SHA-256 request digest and a PostgreSQL-owned Catalog revision. A committed Catalog change makes every previous namespace unreachable, including changes while Redis is unavailable and older in-flight cache fills. Expiration removes old entries. Transaction-local reads bypass Redis to prevent a rolled-back revision from poisoning a later committed revision.

Before-statement triggers acquire the revision lock before domain row locks; list replacement takes that lock before its explicit list lock. Missing-ID write checks stay inside their transaction. Regression tests reproduced a deadlock with the earlier after-statement ordering and a committed revision on a failed 404 write, then passed with these fixes. Cached DTOs are checked for required fields, valid collection elements and published movies before being accepted. Malformed/invalid entries and Redis read/write failures fall back to PostgreSQL.

This deliberately pays one database revision lookup on misses and two on cache hits. Catalog writes serialize on a revision row and invalidation is coarse. Redis memory/eviction must be bounded in deployment. Stampede coordination, performance targets and throughput measurements belong to Phase 07; no homepage latency or hit-rate target is claimed here. Public HTTP success headers retain `public, max-age=60`, so clients/edges may serve an older response for up to 60 seconds. Admin and error HTTP responses remain `no-store`.

## Reproduce

```powershell
cd backend
.\mvnw.cmd -B clean verify
cd ../frontend
npm test
npm run lint
npm run build
cd ..
postman spec lint backend/src/main/resources/static/api/v1/openapi.json --issueType=syntax --no-report-events
postman collection lint postman/collections/catalog-search-browse -f warning
.\tests\resilience\Test-CatalogDiscovery.ps1
```

The backend suite uses real disposable PostgreSQL/Redis through Testcontainers. `CatalogSearchApiTests` covers typo/synopsis search, visibility, tied keysets, query bounds, genre filtering, immediate rename, rollback and worker updates. `CatalogPublicCacheTests` covers shared typed cache hits, negative caching, TTL bounds, cross-view invalidation, stale fills, rollback reuse, structural corruption, failed writes and concurrent lock ordering. Frontend tests exercise discovery, detail, collections, genre/keyset navigation, search, retry/empty/missing states, HTML escaping and late responses during query or genre changes.

`Test-CatalogDiscovery.ps1` runs the packaged API on loopback with its own disposable PostgreSQL/Redis. Four saved Postman requests check the public contract. Additional fixture assertions require `intersteller` to find Interstellar while excluding a draft, immediate rename visibility, cached-detail unpublish, and PostgreSQL fallback during an actual Redis pause plus recovery. The script removes only its own API/containers and writes local logs under `.artifacts/catalog-search-browse/`.

## Final run

On 2026-12-05, the final sequential `mvnw.cmd -B -q clean verify` passed **109 backend tests across 23 suites**, with zero failures, errors or skips, and packaged the executable JAR. All **17 frontend tests**, ESLint and the production build passed. OpenAPI syntax and both Catalog collection lints passed with zero issues. The fresh branch review identified three cache/concurrency findings; each was reproduced before fixing and the final suite includes the regression tests. The packaged-API smoke passed all four saved requests/assertions and the seeded typo, rename, unpublish and real Redis outage/recovery checks; its temporary API and containers were removed. Local logs and `backend-summary.json` are in `.artifacts/catalog-search-browse/`.

This does not establish two-API Nginx routing, browser visual/E2E behavior, live TMDB access, production deployment or performance targets. Existing TMDB failure-preservation evidence remains in the [previous slice](catalog-lists-tmdb-verification.md). API consumer discovery outside this checkout was unavailable with the installed Postman CLI; this slice adds compatible public endpoints and a query parameter.
