# TMDB metadata import implementation plan

> **For agentic workers:** Use superpowers:executing-plans or subagent-driven-development task by task. Preserve existing Catalog ownership and runtime separation.

**Goal:** Admins can search TMDB, preview a movie and import its metadata as a unique, unplayable draft; Sintel (45745) is the first verification case.

**Architecture:** Extend the existing bounded Java HTTP client for both API and worker runtimes. Keep its timeout/body limits and safe failure classification. Fetch external data before opening a database transaction. Catalog owns all new columns, mappings and genre associations. Existing publication, authorization, video processing and playback checks remain authoritative.

**Stack:** Java 21/Spring Boot/JDBC/PostgreSQL/Flyway, React/TypeScript/CSS modules, existing identity transport and UI primitives; no new runtime dependency.

## Contract established before implementation

- `GET /api/v1/admin/tmdb/movies?q=Sintel&page=1`: bounded search, `{items, page, totalPages}`.
- `GET /api/v1/admin/tmdb/movies/45745`: `{movie, importedMovieId}`; details include nullable releaseDate/runtimeMinutes/poster/backdrop/voteAverage and provider genres.
- `POST /api/v1/admin/tmdb/movies/45745/import`: fetch authoritative details, create a draft and return `201` CatalogMovie with Location. Duplicate provider ID returns `409` without modifying an existing movie. Never accept trusted provider metadata from the browser.
- Existing Admin role and CSRF policies apply. Responses are no-store. Invalid input is 400, missing provider ID 404, upstream rate limit 429 with bounded Retry-After, invalid upstream credentials/network/malformed response 502, missing server configuration 503. Caller authentication remains 401/403.
- Add nullable metadata fields to existing Catalog responses. Keep existing MovieInput/editorial update contract and publication behavior. TMDB attribution continues through the approved Credits logo/notice and importer attribution.

## Tasks

- [x] Extend client and tests: encoded title search, language=en-US, bounded pages, optional/null metadata, image-path allowlist and safe failures. Reuse existing worker refresh client.
- [x] Add Catalog-owned V22 metadata migration and unique nullable TMDB-ID constraint. Import genres and movie in one transaction; reuse existing genre names and enforce concurrent duplicate safety.
- [x] Extend catalog hydration without N+1 metadata reads; implement protected import APIs and request tests covering permissions, CSRF, draft visibility, duplicate imports, persistence, nulls and failures.
- [x] Extend React Admin with searchable/paginated results, authoritative preview, import pending/conflict/error states, draft navigation and attribution. Reuse lazy routes and private API transport.
- [x] Wire TMDB_ACCESS_TOKEN to API and worker environments; preserve legacy MOVIE_TMDB_TOKEN fallback. Never inspect/log token values or send them to the browser.
- [x] Update published OpenAPI and saved Postman checks/fixtures; verify against simulated upstream and the real Sintel endpoint. Separate live and simulated evidence.
- [x] Run targeted backend regressions, architecture verification, frontend type/lint/build and record reproducible commands and actual limitations.
- [x] Verify the final authenticated browser flow on the healthy deployment: Sintel is found and previewed, the existing import is recognized and duplicate import is disabled, Admin details are correct, and the public endpoint returns 404 while the movie is a draft. The initial import returned 201 as a draft and a separate later Admin update was corrected using the Unpublish action. The test surfaced a separate 390px Admin-detail horizontal-overflow issue (456px document width), recorded in the verification report.

Provider source: official TMDB documentation for [search](https://developer.themoviedb.org/reference/search-movie), [details](https://developer.themoviedb.org/reference/movie-details), [images](https://developer.themoviedb.org/docs/image-basics) and [attribution](https://developer.themoviedb.org/docs/faq). Orbit discovery was attempted but unavailable (HTTP error); this CLI has no `postman status` command and organization-wide dependency discovery is not available locally. Existing published repository contracts were inspected instead.
