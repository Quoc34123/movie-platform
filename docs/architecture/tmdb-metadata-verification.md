# TMDB metadata search and draft import

## Scope and reuse

Extends Catalog's existing `CatalogTmdbClient`, body/timeout limits and safe upstream failure classification. The existing worker refresh queue, generation fencing, editorial publication and genre behavior remain intact; no second provider client or queue was introduced. New Admin requests use the same client directly, with network work completed before opening a Catalog transaction.

The Java client is now available to API and worker runtimes. `TMDB_ACCESS_TOKEN` is read through backend configuration and Compose; `MOVIE_TMDB_TOKEN` remains a legacy fallback. The old unused `tmdb.access-token` property and worker-only override no longer prevent the configured token from reaching the client. No provider token is returned in an API DTO, embedded into the frontend or sent to the image CDN.

## Contract and persistence

All three endpoints require the existing Admin role. Import also requires the existing CSRF cookie/header. Responses are `no-store`.

| Endpoint | Result |
| --- | --- |
| `GET /api/v1/admin/tmdb/movies?q=Sintel&page=1` | Bounded title search; up to 20 summaries per page, pages 1–500 |
| `GET /api/v1/admin/tmdb/movies/45745` | Authoritative details plus the existing local movie ID, if already imported |
| `POST /api/v1/admin/tmdb/movies/45745/import` | Fetch details on the server, create a draft and return 201 with its Admin Location; duplicate external ID returns 409 |

V22 adds nullable Catalog-owned columns for external TMDB ID, release date, runtime, poster/backdrop URLs and vote average. It also records provider genre IDs. Existing movie IDs and manually created records remain unchanged. The existing title/overview/year fields are reused; no parallel movie table is created. Public/Admin hydration includes optional metadata and an explicitly sourced TMDB rating. Missing ratings are omitted for compatibility with older clients; optional metadata remains nullable.

Import creates the movie, reuses or inserts local genres and writes associations in one transaction. A unique PostgreSQL TMDB-ID constraint protects concurrent imports. The existing Catalog revision lock/order and revision triggers are retained. Duplicate imports do not overwrite editorial changes. A manually created movie without an external ID is not silently merged by title, because titles are not unique identities.

Imported movies are always unpublished and receive no media rows, storage grants or playback sessions. Publication and a ready, authorized video asset are still required by the existing Playback flow. Metadata/images do not imply video rights or video availability. Existing worker refresh continues to update its documented three core editorial fields; this change does not introduce automatic full-metadata resynchronization.

Null/empty optional provider values are mapped to empty overview or missing metadata rather than invented dates/durations. Image paths are allowlisted before constructing fixed HTTPS TMDB CDN references. Existing 128 KiB body limit, connection/response timeouts, Unicode/field limits and no inline retries remain. Invalid inputs return 400; provider missing ID returns 404; rate limiting returns 429 and bounded Retry-After; upstream authentication/network/malformed data return safe 502; absent server configuration returns 503. Caller authentication/authorization remains 401/403.

The lazy React importer is linked from Movies at `/admin/movies/import`. It has explicit title versus ID search, pagination, preview, retry, duplicate navigation and double-submit protection. Numeric titles such as `1917` remain searchable as titles. It reuses identity transport, shared UI, the existing approved TMDB logo and Credits notice. TMDB API requests are backend-only; public poster/backdrop images can load directly from the CDN.

## Verification record

- Initial API test run established the missing behavior: seven tests, six expected route-not-found failures, one permission check passing.
- New database/API tests: **8/8 passed**, covering Admin/CSRF, preview, full draft persistence, genre reuse, editor updates preserving metadata, duplicate and concurrent import behavior, null metadata, malformed provider data and safe failure responses.
- Client tests: **11/11 passed**, using a local HTTP server for actual Java HTTP serialization, bounded bodies, Unicode/field validation, bearer headers, safe images, null values, encoded search, timeout and failure classification.
- Controller error tests: **2/2 passed** for missing configuration and network failure. An independent review found nullable provider-status unboxing; it was corrected and malformed-provider API coverage passed afterward.
- Existing architecture verification: **1/1 passed**. Playback regression suite: **24/24 passed**. Legacy sync/resilience, Catalog API and search suites also passed their targeted runs.
- A timing-sensitive 32-caller public-cache cold-fill test failed under the broad runs with a safe 503, then **passed unchanged in isolation**. The other 18 cache tests passed the broad run. This is not a claim that a fresh complete backend suite passed in one invocation.
- Frontend targeted run: **37 tests across 8 files passed**. After separating numeric title search from ID lookup, **7 tests across the two importer/transport files passed**. TypeScript, zero-warning ESLint and production builds passed; the existing deferred HLS chunk-size warning remains.
- Postman fixture simulation: **2/2 Java adapter tests passed**, including five real HTTP requests to the authored simulation (details, search, empty results, 429 and 503). The fixture is a documented subset, not provider certification. Collection lint: **7 requests, zero errors/warnings**.
- Live provider: `CatalogTmdbLiveProviderTests` **passed 1/1** against the configured provider, searching Sintel and fetching `movie/45745`; it confirmed **Sintel, ID 45745, runtime 14**. Credentials were loaded from local `.env` into the test process only; only public metadata was retained locally.
- Timeout diagnosis: the Java provider request could exceed the old 2-second connection budget in the container. The API profile now uses a 15-second connect timeout and 30-second response timeout; worker refresh keeps its existing 2/5-second settings. The standalone live smoke test uses 30/45 seconds to tolerate variable external network conditions.
- Final targeted backend run: **31 tests, 0 failures, 0 errors, 2 skipped** (`CatalogTmdbSimulationTests` are opt-in and require the simulation URL). Import/sync tests ran with Docker Testcontainers; Flyway validated and applied V22. `-DskipTests package` also passed.
- Local deployment: API containers were rebuilt from the tested JAR and both reached **healthy** readiness on the existing private management listener (9091). Restoring this existing API profile setting was necessary after adding the timeout properties.

Authenticated browser verification completed against the healthy local deployment using Sintel (TMDB 45745). The first import returned 201 with `published=false`; a duplicate import returned 409. A later Admin movie update changed that row to published, so the browser Admin action was used to unpublish it. Current state is `published=false`, the Admin detail endpoint reports the imported TMDB metadata, and the public movie endpoint returns 404. A subsequent authenticated read-only browser pass confirmed the TMDB preview reports the existing movie and disables another import; it made no Admin writes and made no direct browser calls to TMDB.

The mobile Admin movie-detail page currently overflows horizontally at a 390px viewport (document width 456px). The movie import and privacy checks pass, but the responsive detail-page check in `frontend/tests/tmdb.mjs` still fails until that separate layout issue is addressed.

## Reproduction

Set only backend configuration (do not use a `VITE_` variable):

```dotenv
TMDB_ACCESS_TOKEN=<your TMDB read access token>
TMDB_BASE_URL=https://api.themoviedb.org/3
```

Rebuild the existing images and restart API/worker so environment changes take effect. From `backend`, with Docker available for Testcontainers:

```powershell
mvn.cmd '-Dtest=CatalogTmdbClientTests,CatalogTmdbImportTests,CatalogTmdbControllerTests,CatalogTmdbSyncTests,CatalogTmdbResilienceTests,ArchitectureTests,PlaybackApiTests' test
```

Optional direct-provider smoke test (reads `TMDB_ACCESS_TOKEN` from the process environment; never put the token in a command or source file):

```powershell
$env:TMDB_LIVE_TEST='true'
mvn.cmd '-Dtest=CatalogTmdbLiveProviderTests' test
Remove-Item Env:TMDB_LIVE_TEST
```

From `frontend`:

```powershell
npm test -- src/services/tmdb.test.ts src/features/admin/content/TmdbImport.test.tsx
npm run lint
npm run build
```

From the repository root:

```powershell
postman collection lint postman/collections/tmdb-metadata -f warning
postman collection run postman/collections/tmdb-metadata -e postman/environments/local.environment.yaml --no-report-events
```

Without a local Admin `access_token`, authenticated collection requests are skipped. Full import checks require `allow_tmdb_import=true` in a local uncommitted environment and mutate only Catalog. See the [collection README](../../postman/collections/tmdb-metadata/README.md).

Optional authored provider simulation, in separate terminals:

```powershell
postman simulation run postman/simulations/tmdb-metadata/tmdb-metadata.sim.yaml --port 4520 --no-history
# From backend:
$env:MOVIE_TMDB_SIMULATION_URL='http://127.0.0.1:4520/tmdb/3'
mvn.cmd '-Dtest=CatalogTmdbSimulationTests' test
```

For live local browser acceptance, supply existing Admin credentials through `TMDB_ADMIN_EMAIL` and `TMDB_ADMIN_PASSWORD` in the process environment, then run `node tests/tmdb.mjs` from `frontend`. This uses the configured provider and imports Sintel only if it has not already been imported; it never publishes the draft. It checks real search/preview, draft import, duplicate rejection, private draft visibility, responsive detail and absence of browser calls to the provider API.

Provider references: official [search](https://developer.themoviedb.org/reference/search-movie), [details](https://developer.themoviedb.org/reference/movie-details), [image construction](https://developer.themoviedb.org/docs/image-basics) and [attribution](https://developer.themoviedb.org/docs/faq). Orbit discovery was attempted but unavailable; no organization-wide consumer discovery or external publication was performed. The repository's published OpenAPI is updated to 1.23.0; optional fields extend existing responses rather than replacing their contract.
