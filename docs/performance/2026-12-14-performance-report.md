# Frontend production performance audit — 14 December 2026

## Scope and measurement

Audited the React/TypeScript/Vite frontend, route graph, customer/admin data hooks, images/fonts, CSS animation and protected player initialization. Backend application contracts were preserved. Optimizations are intentionally limited to measured startup problems and concrete redundant work.

`frontend/tests/performance.mjs` measures the deployed production application at `http://localhost:8080` using Edge 159.0.4402.55, Playwright and Chrome DevTools Protocol on an Intel i5-1335U Windows workstation. Each route gets three fresh anonymous browser contexts: 390 × 844 CSS pixels, DPR 2, CPU throttling ×4, 150 ms network latency, 1.6 Mbps download and 750 Kbps upload. Headless Edge runs with GPU disabled in both datasets; software rendering also affects interaction timings. Browser cache is cleared between samples; normal HTTP caching remains enabled within a session. Initial content settles before scripted login typing or opening/typing/dismissing search. No payments, registrations or authenticated changes are performed.

LCP is observed through PerformanceObserver; CLS uses the largest session window (one-second gap, five-second maximum), excluding shifts with recent input. Event Timing records the largest observed scripted interaction duration. **That diagnostic is not field INP.** No Lighthouse score, field percentile or real-user Core Web Vitals pass is claimed. The shared Windows/Docker workstation and short anonymous sessions limit timing generalization; byte counts and route-loading behavior are more reproducible than timings.

Transfer bytes come from CDP `encodedDataLength` and include protocol overhead. The initial request cohort is selected before scripted interactions and its completed bytes resolved at session end; this avoids counting unfinished downloads as zero or counting lazy search requests as initial assets. Baseline cohort bytes were reconciled from the saved session request records after this instrumentation issue was identified. Source asset gzip sizes are estimates from Node zlib, distinct from measured HTTP transfer.

Evidence: `.artifacts/performance/baseline-settled/{report,samples}.json` and `.artifacts/performance/optimized-final/{report,samples}.json`, with mobile screenshots alongside each dataset. Preliminary `baseline` and intermediate `optimized` samples are retained for diagnosis and are **not** the comparison dataset. Local artifacts are not a substitute for the checked-in numerical record below.

## Measured results

Medians of three cold sessions per route; decimal KB. Timings are lab observations, not field scores.

| Route | LCP before → after | Reduction | CLS before → after | Initial JS transfer before → after | All initial transfer before → after |
| --- | --- | --- | --- | --- | --- |
| `/` | 13,308 → 8,528 ms | 35.9% | 0.610190 → 0.000301 | 636.4 → 108.5 KB | 971.2 → 214.6 KB |
| `/login` | 9,444 → 4,952 ms | 47.6% | 0.006282 → 0.000059 | 636.4 → 114.2 KB | 1,045.7 → 305.8 KB |
| `/movies` | 10,344 → 6,012 ms | 41.9% | 0.534360 → 0 | 636.4 → 116.8 KB | 851.4 → 187.6 KB |

Final LCP ranges: home 8,300–8,696 ms, login 4,768–5,512 ms, movies 5,692–6,244 ms. Movie-page CLS ranges from 0 to 0.012931; a median of zero does not mean every run had no shift. The intermediate optimization run also showed substantial timing variance (for example login median 6,168 ms), reinforcing the limits of a small shared-host sample.

| Diagnostic | Home before → after | Login before → after | Movies before → after |
| --- | --- | --- | --- |
| First contentful paint | 7,340 → 4,220 ms | 6,892 → 2,256 ms | 7,652 → 3,624 ms |
| Largest scripted interaction duration | 1,224 → 968 ms | 232 → 96 ms | 1,088 → 632 ms |
| Session JavaScript execution | 4,424 → 4,113 ms | 2,407 → 1,472 ms | 4,801 → 4,487 ms |
| Long-task duration above 50 ms | 5,502 → 4,867 ms | 2,115 → 768 ms | 5,379 → 4,490 ms |
| Initial API requests | 5 → 5 | 2 → 2 | 4 → 4 |

Interaction durations remain high for public search in this throttled, software-rendered test. They must not be presented as measured field INP or evidence of a platform-wide INP pass. Long-task excess spans the scripted session and is **not Lighthouse TBT**. CPU improvements are much smaller than transfer improvements; full-session task duration even rose slightly on home (12,566 → 13,153 ms). There is no claim that bundle splitting fixed all main-thread costs.

The raw entry JavaScript shrank 636,133 → 345,674 B (45.7%); entry CSS shrank 153,247 → 57,249 B (62.6%). Home's actual initial JS transfer fell 83.0% because route splitting and HTTP gzip both contribute. Route CSS/JS still loads when needed, so entry reduction does not imply the same reduction in total application code. The deferred HLS engine remains 578,828 B raw and is absent from initial public requests. Vite's warning for this deferred chunk remains visible.

CLS diagnosis identified the old session placeholder exposing a footer that moved offscreen when the catalog appeared. Early public rendering and viewport-sized loading regions removed that startup displacement. Intermediate measurements then isolated a 0.085388 shift in the search dialog when asynchronous suggestions changed its height. A stable, scrollable search surface removed that repeated shift without hiding results or changing keyboard behavior.

## Changes

| Area | Implemented change | Purpose / boundary |
| --- | --- | --- |
| JavaScript/CSS | Lazy route modules; lazy admin shell and global search overlay; homepage remains eager | Avoid downloading account, billing, CMS and playback pages on initial public entry. Accessible loading/error boundaries retained. |
| Startup layout | Public homepage/discovery/search render alongside session restoration; loading regions reserve a viewport | Remove identity → public catalog waterfall and visible footer displacement. Private routes and detail actions still await restoration; public watchlist controls wait for identity. |
| HTTP | Gzip text assets; immutable one-year caching only for hashed `/assets/`; HTML revalidates | Reduce actual bytes without caching private API data. Existing API/media privacy policies retained. |
| Artwork | WebP with JPEG fallback and cover-aware responsive hero sources; source-stable hero image key | Preserve cinematic crop and prevent needless image remounts across slides sharing artwork. Full hero: 118,489 → 36,376 B; auth: 203,087 → 124,530 B. Tall auth shells keep full-resolution artwork. |
| Fonts | Discover Inter stylesheet in HTML, preconnect to font origins, retain `display=swap` | Remove the CSS `@import` discovery chain without changing typography or introducing dependencies. |
| Admin requests | Load bounded catalog snapshot only on dashboard entry or opening admin search | Unrelated admin pages no longer trigger up to 40 snapshot pagination requests; their own authorized resource reads remain intact. Account-keyed reset and 401/403 invalidation retained. |
| Search cache | Cache hits do not renew the original 60-second freshness timestamp | Prevent repeatedly viewed public results from remaining stale indefinitely. Existing 20-entry bound, debounce, cancellation and cursor deduplication preserved. |
| Search layout | Reserve stable dialog dimensions across asynchronous suggestions and exit styling | Prevent the dialog from recentering when its content changes; overflow remains scrollable on mobile. |

## Validation and reproduction

- TypeScript build checks: passed. ESLint with zero allowed warnings: passed. Final production build: passed. No new dependencies or backend code changes were needed.
- Full frontend suite: 232/233 passed across 44 files on the first broad run. The sole failure was the existing detail-navigation test's default one-second wait while its newly lazy module transformed. After making that step explicitly asynchronous with a ten-second maximum, all 47 tests in seven affected files passed, including the failed test. The other 43 files passed the broad run; a second full-suite run was not claimed.
- New regression coverage includes public rendering during a pending identity refresh, disabled watchlist actions until restoration, stable hero image identity, on-demand admin catalog loading/account reset/401–403 invalidation, and non-sliding search cache expiration.
- `tests/performance-smoke.mjs` passed against the final deployed production build and real read APIs: decoded WebP, deferred admin/player/HLS modules, search focus/Escape, stable search height through asynchronous results, lazy movie navigation, mobile overflow, auth WebP, anonymous admin protection, gzip, immutable static cache, HTML revalidation and private `no-store`. No browser page errors were observed in either the smoke run or all nine final timing sessions.
- Nginx configuration validation passed and the web container is healthy. Final production build is served at `http://localhost:8080`. Screenshots were inspected for cinematic crop and responsive layout. Independent scoped code review's restoration-state finding was fixed and re-reviewed; no important finding remained.

Run from `frontend` after building and deploying the production web container:

```powershell
node tests/performance-smoke.mjs
$env:PERF_PHASE = 'verification'
node tests/performance.mjs
```

The harness records the current `dist/assets` inventory, so it must match the deployed build. Do not run compilation, encoding or other heavy tests alongside timing samples. Baseline and final builds are different applications; both used the same harness, viewport, throttling and scripted interactions. The source optimization plan is [2026-12-14-plan.md](2026-12-14-plan.md).

## Audit decisions and remaining bottlenecks

- Public catalog already has a 60-second browser HTTP cache. Adding another general application cache would duplicate freshness rules and complicate abort ownership; none was introduced. Identity refresh already uses single-flight behavior. Private responses are not persisted by these changes.
- Lists use cursor pagination/load-more and admin tables are bounded. Repeatedly loading many pages can still grow DOM size and client filtering cost. No representative large-catalog render trace demonstrated a need for virtualization; this remains a follow-up benchmark rather than added complexity.
- Carousels use native overflow/scrolling, lazy images and transform/opacity interactions. Hero autoplay is opt-in and pauses for focus, hover, hidden documents and reduced motion. Existing fixed aspect ratios and reduced-motion handling remain.
- HLS is already dynamically imported only after an authorized playback start, with native HLS preferred. It remains a substantial deferred dependency. No fake quality/audio options, player engine replacement or unmeasured decoding improvement was introduced. Actual full-length video startup, decoder load, bitrate adaptation and device battery behavior need separate playback measurements.
- Admin dashboard/search still load a bounded snapshot because backend aggregate/search APIs are absent. Genre associated-content checks can require multiple reads; a backend batch/aggregate API would be the appropriate next step.
- External font delivery and server/data latency still affect cold loads. Actual catalog artwork cannot receive responsive variants until image metadata/transformation capabilities exist; arbitrary protected URLs are not rewritten.
- LCP is still slow in the constrained lab setup. Further work needs a main-thread/network trace on representative real devices, including public search interaction latency, before adding memoization or changing rendering architecture. No production user-monitoring dataset exists here to establish field INP or p75 LCP/CLS.
- The measured catalog contains explicitly identified sample titles without film posters/backdrops; the hero uses original fallback artwork. These image savings do not represent a fully populated, poster-heavy catalog or a CDN image delivery benchmark.
- Authenticated profile insertion, very large libraries, real payment provider redirects and administrator datasets are outside the anonymous timing sample. Existing functional tests cover those flows, but their performance has not been quantified here.
