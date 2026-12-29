# Importing TV series from TMDB

Open **Admin → TV Series → Import from TMDB** (`/admin/tv/import`), search a TV title or enter its TMDB TV ID, preview the regular seasons, then choose **Import series as drafts**. A task URL survives page reloads. When complete, open the series and use each episode's upload action. Imported metadata contains no playable video. Review metadata, upload sources and publish the desired episodes and series separately.

The server and worker both need the existing `MOVIE_TMDB_TOKEN` (TMDB API Read Access Token). Credentials remain server-side. TV metadata uses `vi-VN`; the existing movie importer continues to use `en-US`. Season 0 specials are explicitly excluded because the local season model starts at 1. Limits remain 50 regular seasons, 1,000 episodes total and ordinals 1–999. The import creates all supported regular seasons, including empty upcoming seasons.

## API and persistence

Additive OpenAPI 1.25.0 endpoints:

- `GET /api/v1/admin/tmdb/series?q=...&page=1`: TV search.
- `GET /api/v1/admin/tmdb/series/{tmdbId}`: root metadata, regular season summaries, specials exclusion, supported-limit flag and an existing local series ID.
- `POST /api/v1/admin/tmdb/series/{tmdbId}/import`: local validation and durable enqueue; returns 202 and a task Location without waiting for TMDB.
- `GET /api/v1/admin/tmdb/series/imports/{jobId}`: queued, processing, succeeded or failed; successful result includes series ID and counts.

All are admin-only, mutations require CSRF, and responses are no-store. Public provider failures are mapped to safe HTTP errors. The status API does not expose payloads, tokens, stack traces or raw provider errors.

V26 scopes TMDB source uniqueness to `(content_type, tmdb_id)`, because TV IDs and movie IDs are different provider namespaces. Episode provider IDs are validated during fetching but are not assigned to the movie import namespace. Movie sync is restricted to MOVIE records. The catalog owns `catalog_tmdb_series_imports`; the Jobs module exposes only `JobStatusReader` for polling.

An advisory lock serializes enqueue requests for a source ID. Active requests return the same durable job. Failed imports can enqueue a replacement; job ID fencing prevents an older fetched result from committing afterward. The worker fetches and validates the bounded hierarchy outside database transactions, then inserts root, seasons, episodes and genres atomically under the catalog revision lock. Provider failure leaves no partial catalog. Successful/replayed jobs do not overwrite an existing series. A finished marker also prevents replay from recreating deleted content; the user can explicitly import again after deleting a series.

## Repeatable checks

Start the existing provider simulation:

```powershell
postman simulation run postman/simulations/tmdb-metadata/tmdb-metadata.sim.yaml --port 4510 --no-history --output ndjson
```

In a separate shell from `backend`:

```powershell
.\mvnw.cmd '-Dtest=CatalogTmdbSeriesImportTests' '-Dtmdb.series.simulation-url=http://127.0.0.1:4510/tmdb/3' test
```

The simulation-specific test uses the real Java HTTP adapter and worker handler, then verifies drafts and hierarchy in an isolated PostgreSQL database. Other cases use an embedded HTTP fixture to inject mid-season 429s, invalid hierarchy and stale jobs. This is application verification against authored metadata, not provider certification.

By default the suite provisions PostgreSQL and Redis with Testcontainers. On a constrained host, `-Dmovie.tests.external-services=true` allows explicitly configured external test services. Before truncation, the suite requires a loopback PostgreSQL database named `tmdb_series_test_<number>`. Create a dedicated database and set `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`, and the Redis host/port plus a dedicated Redis database (this session used 15). Never point test services at the application database. No production timeout is relaxed by this option.

Saved contract requests are in `postman/collections/tmdb-series`. The write request skips unless `allow_series_import=true`. `frontend/e2e/tmdb-series-import.mjs` exercises the deployed UI, reloadable progress, mobile viewport and episode upload links with controlled API responses. It does not test a real iPhone or real TMDB availability.
