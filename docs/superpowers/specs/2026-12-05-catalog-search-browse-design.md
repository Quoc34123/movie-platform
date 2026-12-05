# Catalog search, cache and browsing

Continue Phase 04 of the supplied roadmap. Visitors can discover published films without signing in: home shows recent movies and curated list links; browse supports genre filtering and keyset pages; search tolerates `intersteller`; movie and curated list detail display text safely. Preserve the existing dark/gold visual language and Identity routes. Playback belongs to later phases.

## Contract and implementation decisions

- Add public `GET /api/v1/search?q=…&limit=20&before=<uuid>` returning the existing MoviePage. Require 2–120 Unicode code points after trimming; reject controls and malformed Unicode. Search title/synopsis using PostgreSQL `simple` FTS, with title trigram similarity as a typo fallback. Order by created_at/id descending for deterministic keyset paging; no relevance cursor. Only published movies qualify, including cursor anchors.
- Add public `GET /api/v1/genres?limit=20&after=<uuid>` returning GenrePage. Extend public movies with optional UUID `genre`; pagination stays bounded at 1–50. Existing requests remain compatible.
- Flyway V8 adds pg_trgm and stored generated tsvector plus partial GIN indexes. Generated projection changes in the same transaction as admin writes and worker refresh; no asynchronous search projection.
- Cache public movie/list/genre/search responses in shared Redis. Positive TTL is 48–72 seconds; missing details use 8–12 seconds. Invalid requests and other errors are never cached. SHA-256 request keys bound key size. Admin/session/error HTTP responses remain no-store; public successes retain public,max-age=60. Browser/edge responses can therefore remain stale up to 60 seconds.
- A PostgreSQL singleton revision advances transactionally via statement triggers on Catalog tables. Read the committed revision before each cache lookup, namespace Redis keys by it, and verify the revision before returning a cached value. This invalidates all Catalog views across both APIs and worker writes, including during a Redis outage; old in-flight fills stay in an old namespace and expire. PostgreSQL remains required on cache hits. Redis failures/corrupt entries fall back to PostgreSQL. Coarse invalidation serializes Catalog writes; performance optimization/stampede control belongs to Phase 07.
- Use URL query parameters for browse/search state. Abort superseded fetches and prevent stale results or Load more pages from crossing filters. Include loading, retry, empty and missing-film states, accessible links/forms, and text rendering (never raw HTML).

## Evidence

Integration tests use PostgreSQL/Redis Testcontainers; test typo matching, transactional rename/rollback/TMDB changes, drafts, keyset ties, cache reuse/negative entries/revision fencing and Redis failures. Frontend tests exercise navigation, filtering, pagination, errors and HTML escaping. Save Postman requests and lint the contract. Record live limitations honestly.

Sources: [PostgreSQL 17 pg_trgm](https://www.postgresql.org/docs/17/pgtrgm.html), [generated search vectors](https://www.postgresql.org/docs/17/textsearch-tables.html). All decisions above fill in implementation details of the approved roadmap; they are agent choices.
