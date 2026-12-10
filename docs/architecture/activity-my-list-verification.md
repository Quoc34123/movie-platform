# Profile My List

Date: 2026-12-10. Branch: `feature/activity-my-list`, based on merged Admin Upload commit `32e2534`.

## Operation and contract

Authenticated viewers open **My List** at `/my-list`, choose one of their own profiles and browse saved published films. Movie detail provides explicit save/remove actions for a selected profile. Profiles have separate lists; saving requires neither Premium nor email verification and grants no playback access. Lists contain at most 500 saved entries. Duplicate saves/removals are idempotent, and saving again does not move an existing entry.

The [OpenAPI contract](../../backend/src/main/resources/static/api/v1/openapi.json) defines GET `/api/v1/profiles/{profileId}/my-list` and PUT/DELETE `/api/v1/profiles/{profileId}/my-list/{movieId}`. All require live bearer authentication; PUT/DELETE also require the existing CSRF cookie/header pair. Every profile response is `no-store`. Missing and foreign profiles return the same 404. Only published movies can be saved; unpublished/deleted movies are hidden on read, and their UUID can still be removed. Hidden rows count toward the storage cap.

Activity owns V12 `activity_my_list`, referencing profile/movie UUIDs without cross-module SQL or foreign keys. Identity's `lockOwned` requires an existing transaction and holds its account row lock until the Activity operation commits. Profile deletion publishes synchronous `ProfileDeleted` inside that same transaction; Activity cleanup joins it. Deletion waits for an earlier save and removes its row; a save waiting for deletion checks ownership after commit and fails. Rolling deletion back restores both the profile and its saved films.

Catalog's bounded root facade returns current published summaries in one batch. Keyset pagination orders raw saved rows by timestamp/UUID descending, with pages of 1..50 (default 20). A cursor remains usable after its anchor is removed. Hidden rows may produce an empty page with a next cursor, so the UI retains Load more. Profile switches discard old list state; late initial/removal/save responses cannot update the new profile. Failed pagination retries the same cursor and keeps already loaded entries.

## Verification

Executed locally against this branch:

- Initial route test failed as expected: authenticated GET returned 404 before the controller existed. Initial UI suite failed because its page module did not exist. A review-found pagination retry issue was reproduced with a failing test before correction.
- Focused Activity/Identity/architecture run: 17 tests passed, zero failures/errors/skips (nine Activity cases, seven profile cases and module verification).
- `cd backend; .\mvnw.cmd -B clean verify`: 184 tests, zero failures/errors, 10 environment-gated skips; packaged JAR built. A final additional concurrency test was subsequently included in the focused Activity rerun, recorded below.
- Final `cd backend; .\mvnw.cmd -B "-Dtest=MyListApiTests" test`: all ten Activity tests passed with zero failures/errors/skips, including both save/delete orderings.
- `cd frontend; npm.cmd test`: 53 tests across ten files passed. ESLint and production build passed. Vite retains the existing warning for the lazy hls.js chunk above 500 kB; this slice adds no runtime dependency.
- OpenAPI syntax lint and `postman collection lint postman/collections/activity-my-list -f warning`: no issues; 18 request files, zero warnings/errors.
- `tests/resilience/Test-CatalogDiscovery.ps1 -AdditionalCollection postman/collections/activity-my-list`: passed against the real packaged API with disposable PostgreSQL/Redis. All 18 My List requests and 18 assertions passed, plus four saved Catalog requests and actual Redis outage/recovery, rename and unpublish checks. This run uses direct loopback HTTP, not a reverse proxy, provider mock or deployed service.
- Read-only whole-branch reviewer found no important correctness/security issue. Minor pagination-retry behavior was corrected and tested; additional reverse-order save/delete and stale UI completion coverage was added.

The prior Catalog discovery UI test timed out while immediately polling the large home-page DOM by role. It now waits for the asynchronously loaded title with a text query before retaining the original role/navigation/security assertions. The default full frontend command then passed; no timeout was increased.

Saved CLI output stays under ignored `.artifacts/activity-my-list/` and `.artifacts/catalog-search-browse/`. CI now installs pinned Postman CLI 1.75, lints the collection, runs the packaged HTTP fixture and retains its evidence. The fixture uses hidden Windows launch options only on Windows, allowing the same command in Linux CI. Local CLI 1.75 does not implement `postman status`; no cloud workspace/account publication or organization dependency graph was used. Remote CI for this branch has not yet run.

Continue Watching, authorized Viewer playback, playback progress/resume, account deletion and load targets remain future slices. Existing live Stripe and browser Media acceptance gaps remain open. These checks do not establish deployed browser or production/load acceptance.

References: [design](../superpowers/specs/2026-12-10-activity-my-list-design.md), [implementation plan](../superpowers/plans/2026-12-10-activity-my-list.md).
