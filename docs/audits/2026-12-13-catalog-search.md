# Catalog, search and CMS integration audit — 2026-12-13

Evidence is source inspection of the current working tree, including existing uncommitted work. No browser, backend, database or network requests were run. Findings below establish code paths and contract differences; they do not establish live deployment health. After the initial read-only audit, the parent authorized the small UI wording changes recorded below. No backend files were changed.

## Remediation in this audit

- Renamed the search default option from “Search relevance” to “Newest added”, preserving existing `sort=relevance` URLs and API order. Added a selected-option assertion to the existing search page test. The test was not run here; the parent owns checks.
- Made the home collections rail explicitly show the first-page collection count and newest-added ordering, plus a more-available notice when `nextCursor` exists. Collection pagination remains a capability gap.

## Findings

### Medium: default search ordering is incorrectly called relevance

`frontend/src/features/search/SearchPage.tsx:25` preserves the API order for the default and explicit `sort=relevance` selections; line 28 names that selection **Search relevance**. The API applies full-text/trigram matching but orders every match by `created_at DESC, id DESC` (`backend/src/main/java/com/movieplatform/catalog/internal/CatalogStore.java:176`, `:192`). The checked-in OpenAPI explicitly says “not relevance order” (`backend/src/main/resources/static/api/v1/openapi.json:2652`). A newer weak match therefore precedes an older strong match while the UI claims relevance. Rename the option to newest added/API order, or implement a real ranked search contract with compatible pagination.

### Medium: CMS conflict checks cannot prevent concurrent metadata loss

The movie editor checks a fresh GET against its original data before issuing a full replacement PUT (`frontend/src/features/admin/content/MovieForm.tsx:49`, `:55`). Publish/unpublish similarly reads a fresh movie then sends all editable metadata back with a changed publication flag (`frontend/src/features/admin/content/MovieActions.tsx:24`, `:27`). The backend update is conditioned only on movie ID, and replaces genres too (`backend/src/main/java/com/movieplatform/catalog/internal/CatalogStore.java:122`, `:129`, `:134`). A second administrator can save after the preflight GET and before the PUT; the subsequent publication toggle or editor save silently overwrites their title/synopsis/year/genre changes. The UI check detects changes before the read, not this race. Use an atomic version/If-Match condition, or a separate publication operation that updates only publication status. This is a source-inferred concurrency scenario, not a reproduced runtime failure.

### Low: public collections beyond the first 20 have no discovery path

`frontend/src/services/catalog.ts:33` fixes list reads to `limit=20` and exposes no cursor argument. The home page renders those entries and ignores `nextCursor`, with no “View all” or load-more link (`frontend/src/features/home/HomePage.tsx:62`). The backend supports `before` pagination (`backend/src/main/java/com/movieplatform/catalog/internal/CatalogListController.java:23`). There is only a `/lists/:slug` detail route, not a list index (`frontend/src/App.tsx`). With more than 20 published lists, older collections remain reachable by known URL but cannot be found through the app. Add list pagination/index or explicitly scope the rail as a selected sample.

## Action inventory and source-level integration status

| Surface/action | Integration and limitation |
| --- | --- |
| Home film hero, film details and quick play | Real IDs link to `/movies/:id` and `/watch/:id`; selected profile is supplied to play links. Playback availability remains a player check. No artwork/runtime/rating is invented for live records. |
| Home save buttons | Call `identity.saveMovie`; guests and missing profiles route to login/profiles. Saves have busy/error states. Existing list membership is not loaded here, so a previously saved film initially displays Add; the detail page does load membership. |
| Home latest/upcoming | Derived from the first 20 movies, not a global release feed. Latest rail explicitly discloses current-page scope (`HomePage.tsx:56`, `homeModel.ts:19`). Trending/popularity/series/recommendations render honest unavailable states. |
| Home genres | First 50 genres only, with View all linking to `/genres`; discovery loads all genre pages. |
| Discovery `/browse`, `/discover`, `/movies`, `/genres` | Real public movie endpoint; genre is sent to API. Year/title sort are applied to loaded results, explicitly disclosed. Cursor load-more deduplicates IDs, preserves results on errors, exposes retry. Grid/list and filters persist in URL. |
| Discovery unsupported filters | Country/language/rating/popularity controls are disabled live, with metadata-unavailable hints. Popular/rating sort options are disabled; unsupported sort URLs get an explanatory notice. Type Series remains selectable on generic discovery and gives no matches; `/tv` deliberately skips the movie request and explains the missing series API. These are disclosed capability gaps, not real series support. |
| Search submit/overlay/history | Public `/search?q&limit&before`; 300 ms debounce, cancellation, 60-second first-page cache, retry, deduplicated pagination. Query length is 2–120 code points in model/backend. Search history is per-session scoped storage. Genre/year/sort operate on loaded results with visible disclosure. Series/people tabs disabled. See relevance finding above. |
| Public movie detail | Real `/movies/:id` with 404/retry states; profile selection, billing access gate, progress, list membership pagination, add/remove, share fallback, genre links, same-genre related titles. Trailer modal creates real TRAILER playback only for a verified account/profile. Credits/gallery/reviews/rich metadata/recommendations are honest unavailable states. |
| Public collection detail | `/lists/:slug` maps to actual endpoint; missing/error/empty states supplied. Backend returns collection movies without a movie-page cursor, so detail page's lack of pagination is consistent with its contract. |
| CMS movie listing | `/admin/movies?limit=50&before`; search/status/sort apply to current page and are clearly labeled. Next/newest, refresh, create, detail, edit, upload links all have target routes. |
| CMS create/edit | Actual POST/PUT and supported fields: title, synopsis, year, published, genre IDs. Genres collected up to 1,000 with explicit completeness warning and retained unknown assignments. Draft default, field validation, unsaved-change navigation guard, ambiguous-write duplicate prevention. Missing artwork/cast/runtime/etc. explicitly explained. |
| CMS publish/unpublish/delete | Actual PUT/DELETE with confirmations, errors and unknown-outcome handling. Publication explicitly does not promise ready media. Delete says media cleanup is outside operation. Conflict race described above. |
| Genre CMS | Actual alphabetical `/admin/genres?limit=20&after`, usage reads, create/rename/delete endpoints. Search/sort scope clearly page-local. Delete rechecks usage and server enforces dependencies; duplicate names and unknown outcomes surface errors. |
| Collection administration | Backend has admin list GET/POST/PUT/DELETE (`CatalogListController.java:36–59`), but frontend has no list service methods, admin navigation entry or route. This is unused backend capability, not a broken displayed control. |
| TMDB metadata sync | Backend POST `/admin/movies/{id}/tmdb-sync` (`CatalogController.java:102`); no frontend action. Another unused backend capability. |
| TV/episodes CMS | Routes resolve to explicit capability pages, not CRUD forms. |

## Security and fixture isolation

Public catalog GET routes are explicitly permitted; `/api/v1/admin/**` requires ADMIN (`backend/src/main/java/com/movieplatform/catalog/internal/CatalogSecurity.java:16`). `AdminShell.tsx:39` also refuses to render the workspace for non-admin accounts. Identity service owns authenticated/CSRF-aware writes; public catalog fetches omit credentials (`frontend/src/services/catalog.ts:12`). This audit did not exercise server authorization.

Home, discovery and detail preview modules are lazily available only behind `import.meta.env.DEV` plus explicit `preview=cinema` query (`HomePage.tsx:15`, `DiscoveryPage.tsx:16`, `MovieDetailPage.tsx:17`). Each preview displays a fictional-development notice. Home/discovery saves skip identity writes in demo mode; detail suppresses billing/progress/list reads and uses local preview state. Fictional play/details actions open preview dialogs or preview routes, rather than submitting fixture IDs to live services. Production build removal was not verified here.

## Checks performed

Read frontend routes, catalog/identity/admin service calls, home/search/discovery/detail components and hooks, CMS movie/genre forms and actions, catalog controllers/store/security/models, and relevant OpenAPI search description. Used `rg` and PowerShell source reads; made only the authorized UI wording and test assertion changes above. Existing dirty files were otherwise preserved. Runtime navigation, visual behavior, deployed API responses and mutation outcomes remain unverified.
