# Series verification — 2026-12-25

Scope: episodic catalog, admin season/episode management, profile-owned resume, episode playback navigation, upload/playback guards, and compatibility with existing movies. Existing unrelated pending changes were preserved. No commit, push, or external Postman publication was performed.

## Completed checks

Logs are local ignored artifacts under `.artifacts/`.

| Check | Result | Evidence |
| --- | --- | --- |
| Catalog integration | 13 passed | `series-catalog-final-green.log` |
| Architecture, media upload, playback | 1 + 25 + 27 passed | `series-backend-green.log` |
| Profile-owned series resume | 2 passed on focused rerun | `series-resume-green.log` |
| Final cache DTO, diagnostics, revision regression suite | 20 passed | `series-cache-green-final.log` |
| Admin UI | 32 passed | `series-admin-green.log` |
| Final detail / episode picker rerun | 7 passed | `series-viewer-final-retest.log` |
| Final player checks | 12 passed | `series-player-final-tests.log` |
| TypeScript and production frontend build | Passed | `series-viewer-tsc.log`, `series-ui-build.log` |
| ESLint | Passed | `series-ui-lint-final.log` |
| New Postman collection lint | 0 errors, 0 warnings | `series-postman-lint.log` |
| Latest backend package | BUILD SUCCESS | `series-backend-package-final.log` |
| Latest API / worker images | Built | `series-api-image-final.log`, `series-worker-image-final.log` |
| Final live public HTTPS collection | 7/7 passed, exit 0 | `series-postman-after-app-close.log` |

The initial cache regression run failed the two positive cache cases before the validator was extended for hierarchy/context DTOs; the draft-safety cases already passed. The final suite passed all 20 tests after that correction. Resume integration fixtures needed a test-only Redis connection timeout/warmup on this constrained host. Production Redis timeouts were not relaxed.

## Deployment and live checks

V25 was applied successfully to the existing database, retaining the 26 existing MOVIE rows. The series frontend was served through the public HTTPS tunnel before the final backend cache correction. API and worker images now contain that correction.

After the user authorized closing Zalo and Discord and those processes were stopped, the final live HTTPS collection passed all 7 assertions with exit 0 (`series-postman-after-app-close.log`). Both public catalog filters returned 200, an invalid top-level type returned 400, missing hierarchy/context returned 404, and both authentication boundaries returned 401 with no-store. The run took 16.7 seconds, with mean response time 1,585ms and maximum 2.6 seconds. This confirms these checks at that time; it is not a sustained-load benchmark.

Previous unsuccessful runs are retained: `series-postman-live-final-ready.log` passed 5/7 and `series-postman-live-ready.log` passed 6/7 under severe paging pressure. Catalog reads had returned 503/504. Separate local warm series/movie reads also returned 200. The workstation remains memory-constrained, so startup and future contention can still increase latency.

Final runtime observations: all eight core services are running, API/web/PostgreSQL/Redis/Mailpit report healthy, and worker startup completed. The public HTML and OpenAPI both returned 200; OpenAPI reports 1.24.0 and HTML references `index-D978uRQ5.js`. Runtime public URL and signed upload endpoint both match the active HTTPS tunnel. The PUT-only upload proxy rejects GET with 405. V25 and the 26 MOVIE rows were rechecked after restart. No end-to-end upload success is claimed.

Use `compose.public-preview.yml` with the base compose file to retain the public upload origin, existing data volumes, and one API plus worker. HA and monitoring are optional profiles. Do not use a volume reset to resolve startup trouble.

On this 8GB workstation, the user authorized temporarily stopping OneDrive sync. Continued paging pressure required a local `%USERPROFILE%/.wslconfig` with a 2GB WSL memory cap, 2GB swap, page reporting, and `autoMemoryReclaim=dropCache`, followed by a Docker/WSL restart. This workstation setting is outside the repository and applies to WSL globally; only Docker Desktop was running at the time. See [Microsoft WSL configuration](https://learn.microsoft.com/en-us/windows/wsl/wsl-config).

No production cache deadline or Redis timeout was increased to conceal the resource problem. Live metrics recorded Redis connection/read timeout and catalog deadline failures. The user separately authorized temporarily stopping Zalo and Discord; both were stopped before the passing final run. OneDrive, Zalo and Discord were left closed to preserve test headroom and can be reopened by the user.

Physical-phone autoplay/fullscreen and a complete browser upload/transcode/watch session with an actual episodic media file have not been verified by these automated checks. No protected media was fetched or sample published series inserted for testing.

## Admin navigation and discoverability follow-up

The deployed frontend contained the series editor, but the existing TV Series and Seasons and Episodes sidebar destinations still rendered old capability placeholders. Both routes now open the working series catalog with the existing server-side `contentType=SERIES` filter, preserving cursor pagination. The catalog provides a dedicated Create series link that preselects Series and uses the correct submit label. Series rows link to hierarchy management, and each episode's full-video upload link is visible while editing controls are collapsed.

Validation after this correction:

- `series-admin-menu-green.log`: 31 tests passed across App routing, identity client, catalog editor, and episode manager. The preceding red runs reproduced the missing entry point, hidden upload action, placeholder routes, and missing server filter.
- `series-admin-menu-build-final.log` and `series-admin-menu-lint-final.log`: production TypeScript/build and targeted ESLint passed.
- `series-admin-menu-browser-verified.log`: Edge browser acceptance passed against the deployed loopback frontend with controlled API responses. It follows both sidebar destinations, creates a fixture series/season/episode, opens the visible episode upload link, and verifies the episode ID and FULL source type are prefilled. It creates no real records or uploads. The reusable runner is `frontend/e2e/series-admin.mjs`.
- `series-admin-menu-api-live.log`: all 6 assertions passed against the real public HTTPS API, covering CSRF, admin login, owned ADMIN account, the server-filtered admin series page with no-store, and logout. Credentials were passed at runtime; no credentials or tokens were committed.
- Public `/admin/tv` HTML returned 200 and references the deployed `index-BoH-DqtH.js`. The public URL is unchanged. The worker was paused during the resource-intensive frontend checks and restored afterward.

Earlier browser logs retain a failed locator assertion for the source-type select; using its accessible combobox role corrected the test locator. The final browser run above verified both upload prefilled values successfully. These checks still do not claim a real media upload/transcode/watch acceptance session.

## Reported blank page follow-up

At the time of investigation, the public series HTML and local health endpoint returned 200 and the core containers were running. The current ngrok tunnel targets localhost:8080. A normal fresh browser receives the ngrok free-tier consent screen first; after choosing Visit Site, it rendered the admin access guard and login form successfully (`blank-normal-browser.log`, exit 0).

An additional browser check against the real HTTPS site logged in with the newly provisioned test admin, verified the TV Series page and Create series action at desktop width, reloaded the Seasons and Episodes page at a 390px viewport, and successfully logged out that test session (`blank-live-browser.log`, exit 0). This run used the ngrok skip-warning header to test the application separately from consent. The Google Fonts request failed, but the application still rendered and there were no reported page JavaScript exceptions. Mobile viewport emulation does not establish physical Safari compatibility.

The user's blank screen was not reproduced by these checks. Device, browser and exact affected URL were requested to identify the remaining difference. No application change was made based solely on an unconfirmed cache or JavaScript-failure hypothesis.

The user subsequently identified iPhone Safari and reported iOS 26.6.2. This rules out treating the report as an older-Safari compatibility problem without further evidence. Playwright WebKit 27.2 was downloaded, but its Windows host dependency validation and native launch failed; no Safari/WebKit application pass is claimed. This environment failure is retained in `safari-webkit-install.log` and `safari-webkit-native.log`.

Added `/browser-check.html` as a standalone on-device diagnostic page. It shows HTML/JavaScript loading, browser version, entry asset HTTP status/content type, uncaught script/module failures, and whether the app created DOM content. It displays results locally for copying or screenshots, without remote error uploads or credential capture. It loads the existing application at the TV Series route to exercise the user's actual Safari rather than simulate an older engine. The page returned HTTP 200 and passed its browser check (`safari-check-browser-final.log`, exit 0). The source is `frontend/public/browser-check.html`; it was added to the deployed web image without changing application bundles. Core services, including the temporarily paused worker, were restored. A result or screenshot from the affected iPhone is still required to determine its failure.
