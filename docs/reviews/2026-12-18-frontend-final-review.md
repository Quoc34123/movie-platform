# Movie Platform frontend final review — 18 December 2026

## Outcome

The current production build renders across public, authentication, customer, and administration routes. The responsive audit covered 63 route scenarios at 320, 375, 390, 768, 1024, 1280, 1440, 1920, and 2560 px in portrait and landscape (1,134 cases, fixture APIs). The live production audit covered 32 routes at 390 and 1440 px (64 cases). It found no horizontal overflow, broken images, unnamed buttons, duplicate poster-fallback labels, or browser page errors. It did record intermittent API 502/503 responses. The platform is suitable for further integration testing, but a commercial launch is blocked by backend reliability, incomplete catalog data, and unverified live purchase/playback journeys.

Production frontend: <http://localhost:8082>. Screenshots and machine-readable evidence: `.artifacts/final-review/`, `.artifacts/responsive/`, and `.artifacts/admin/`. Port 8080 is occupied by another local project.

## Pages reviewed and implemented

| Area | Routes and capability |
| --- | --- |
| Public | Home, discover/browse, movies, genres, TV information, search, movie and collection details, pricing, help/FAQ, credits, social, terms, privacy, cookies, notifications, and 403/404/500/offline/503 states. |
| Authentication | Sign in, register, email verification and resend, forgot/reset password, protected-route redirects. |
| Customer | Profiles, account sections (profile, security, subscription, billing, preferences, notifications, privacy), My List/watchlist, Continue Watching, watch history, player, checkout and payment result. |
| Administration | Dashboard, movie list/create/detail/edit/TMDB import, genres, users, media library/uploads, analytics, subscriptions, transactions, settings, and TV/episode capability pages. |

The production TV and recommendation sections display explicit unavailable/empty states because their data is not supplied. Anonymous admin routes show an access guard. Admin pages and customer states were also exercised with intercepted fixture APIs.

## Improvements in this review

- Updated catalog poster fallback styling and removed repeated fallback labels from cards that already display the movie title. The measured duplicate count on `/movies` fell from 18 to 0 at 390 and 1440 px.
- Added a repeatable live route audit that records responsive, image, accessible-name, browser-error, and server-error evidence and captures screenshots.
- Made existing browser journeys accept configurable local app URLs so they can run against the production port.
- Updated the performance smoke assertion to accept real HTTPS catalog artwork when no WebP source is supplied and to wait for the asynchronous hero to render.

Modified files in this review: `frontend/src/features/home/HomePage.module.css`, `frontend/tests/final-review-live.mjs`, `frontend/tests/billing-administration.mjs`, `frontend/tests/media-library.mjs`, `frontend/tests/user-genre-management.mjs`, `frontend/tests/motion.mjs`, and `frontend/tests/performance-smoke.mjs`. The working tree also contains earlier backend, TMDB, media, responsive, and frontend edits; this report does not attribute those changes to this final pass.

## Verification

| Check | Result |
| --- | --- |
| ESLint | Passed (`npm run lint`). |
| TypeScript | Passed (`npx tsc -b --pretty false`). |
| Unit/component tests | 242 passed, 0 failed with isolated workers (`.artifacts/final-review/unit-isolated.json`). An initial unrestricted worker run timed out under local resource contention. |
| Production build | Passed (`npm run build`) and Docker web image rebuilt. Vite warns that the lazy HLS chunk is 578.82 kB. |
| Browser journeys | 19 unique scripts passed after reruns: authentication, homepage, discovery, search, movie detail, library, account, player, checkout, pricing, admin, content, user/genre management, media library, billing administration, support, design system, layout, and motion. These largely use intercepted API fixtures. The player script uses the real HLS engine with fixture media. The admin search journey was timing-sensitive on two runs and passed on a subsequent production run. |
| Production browser smoke | Passed: decoded hero artwork, deferred admin/player code, search focus and dismissal, mobile overflow, auth artwork, admin role guard, cache headers, and no browser page errors. |
| Responsive audit | 1,134 fixture-backed route/orientation/width cases passed. Live production: 64 cases with no measured frontend layout or accessibility-name defects; 4 cases recorded API 502/503 responses. |
| Throttled mobile sample | At 390 px, 4× CPU slowdown and 1.6 Mbps download, one cold run each: LCP home 6.49 s, login 5.99 s, movies 3.73 s; CLS ≤0.00031. This is a local synthetic sample, not field performance. |

## Critical journeys and integration boundary

Registration/login, browse/search/detail, watchlist, player/resume, subscription/checkout, account management, admin content editing, and user management have browser coverage with fixture responses. Their live end-to-end completion was **not** established with real customer/admin credentials, verified email, configured payment provider, and playable media assets. No claim of a successful real purchase or real playback session is made.

The production route audit captured 503 from `/api/v1/auth/refresh` on login, register, and notifications at 390 px, plus 502 from `/api/v1/auth/csrf` and `/api/v1/genres` on browse at 1440 px. Nginx logged upstream servers temporarily disabled while waiting for response headers and then “no live upstreams”; API containers remained healthy and logged 503 responses. A separate direct catalog request returned 200. This points to an intermittent service/gateway issue under rapid repeated full-page loads, but its root cause is not yet established. The earlier reported `/api/v1/playback/sessions` 503 also needs a real authenticated reproduction with backend tracing.

## Remaining dependencies and recommended work

1. **P0: API reliability.** Trace 502/503 by request ID across Nginx, API, database, Redis, and upstream dependencies; reproduce with controlled concurrent load. Re-run the live route audit once stable.
2. **P0: Real playback and billing.** Verify session creation/resume with a verified customer, active entitlement, and playable media; verify checkout and webhook completion with configured payment credentials. Keep the existing UI error states while investigating.
3. **P1: Catalog quality.** Supply licensed posters/backdrops and complete metadata. Many live catalog cards currently rely on designed fallbacks. Populate series/episodes, popularity, recommendations, reviews/cast, and editorial collections when backend models are ready.
4. **P1: Mobile performance.** Investigate the home hero image and external font delivery under cold mobile conditions; repeat several runs and collect real-user LCP/INP before setting a budget. Keep the HLS engine lazy and consider reducing its chunk cost.
5. **P2: Test stability.** Make the admin search browser journey wait for the catalog snapshot explicitly and run all browser suites in CI against a dedicated production preview. Add a live authenticated smoke environment with seeded, disposable accounts.

No working feature was removed to obtain passing checks.
