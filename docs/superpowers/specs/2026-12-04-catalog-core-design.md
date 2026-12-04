# Catalog core design

Continue Phase 04 from merged Identity PR #9 on `feature/catalog-core`. This slice establishes the Catalog-owned movie and genre data, public browsing reads, and admin-only writes. It deliberately leaves curated lists, TMDB ingestion, Redis cache, search indexing and frontend browsing to subsequent Phase 04 slices.

## API and data

- UUID primary keys; `catalog_genres`, `catalog_movies`, `catalog_movie_genres` belong only to Catalog. Movie/genre writes are transactional. Genre deletion is rejected while referenced by a movie. Normalized genre names are unique without case sensitivity.
- A movie has title, plain-text synopsis, optional release year, explicit published flag and zero or more genres. Admins create drafts by setting `published: false`; `published: true` makes the movie visible. Validation rejects blank/oversized fields, invalid years and unknown genre IDs; no HTML is rendered from input.
- `GET /api/v1/movies?limit=20&before=<uuid>` returns only published movies ordered by `(created_at,id)` descending, with `items` and `nextCursor`. The cursor is the last returned movie ID and refers to a published movie; missing/hidden cursors return 400. Limits are 1–50. `GET /api/v1/movies/{id}` returns a published movie or 404. Successful public reads use `Cache-Control: public, max-age=60`; errors and admin reads/writes use `no-store`. Published reads may be stale for at most 60 seconds at shared caches; later cache invalidation will shorten this.
- `/api/v1/admin/genres` supports GET/POST and `/{id}` supports PUT/DELETE. Genre GET pages by `(lower(name),id)` with `limit` and `after`. `/api/v1/admin/movies` supports GET/POST and `/{id}` supports GET/PUT/DELETE. PUT replaces all editable movie fields and genre IDs. Successful create returns 201 and Location. Admin APIs require a live ADMIN bearer token and CSRF for unsafe methods. VIEWER and anonymous requests cannot mutate data. List endpoints cap at 50.
- Public detail and list expose no draft movie, including through a cursor. Store and controller errors use the shared English problem format.

## Boundaries and tests

The Catalog module owns repositories and tables. Identity supplies only authenticated role claims through Spring Security; Catalog does not import Identity internals. Public reads must continue to work without a bearer token. Integration tests cover migration constraints, admin/viewer/anonymous access, CSRF, draft visibility, genre reference integrity, keyset ordering and update transaction rollback. OpenAPI and a saved Postman collection record the new contract.
