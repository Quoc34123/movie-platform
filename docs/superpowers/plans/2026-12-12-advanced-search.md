# Advanced catalog search

Extend the existing React/TypeScript application, shared UI and search endpoint without backend changes or dependencies.

1. Add tested query validation, literal match highlighting, and bounded per-account session search history. Save submitted queries only, tolerate unavailable/corrupt storage, support clear.
2. Build a shared abortable search resource: 300ms debounce, minimum two characters, bounded short-lived cache, cursor pagination, deduplication, stale-result protection, explicit retry.
3. Replace the global search form with a wide accessible dialog. Autofocus the combobox; Arrow Up/Down and Enter navigate movie suggestions while DOM focus remains in the input. Escape closes the existing dialog. Show recent searches and real catalog suggestions for an empty query; label unavailable trending data honestly. Use existing artwork fallback when API artwork is absent.
4. Replace the search route with a cinematic results page: URL query, title/count, All/Movies tabs, disabled unsupported TV/People tabs, URL genre/year filters, sorting, responsive shared cards/grid, literal title/synopsis highlights, loading/error/empty and cursor load-more states. Filters and sorting explicitly operate on loaded records.
5. Verify model/hook/UI tests, existing catalog/layout regressions, lint/build, and Edge browser keyboard, cancellation, history, pagination and mobile checks. Preserve working navigation and business logic.

Design calls: sessionStorage is scoped by account and browser tab; only explicit submissions enter history. Empty-query catalog suggestions are not called trending. No unsupported endpoint or fabricated live data. Shared Dialog gets an optional className for the wider search presentation.

## Delivered and verified

- Global dialog and `/search` now use the shared search resource and cinematic UI. Existing search implementation removed to avoid duplicate behavior. Shared cards accept an optional text renderer for safe match highlighting.
- ESLint and TypeScript/Vite production build passed. Existing large hls.js chunk advisory remains.
- Final search/layout/shared UI/App/home suite: 24 tests passed. Catalog regression suite rerun separately: 8 tests passed. Its retry test now targets a failed search request specifically rather than whichever independent API request happens first.
- Edge browser checks passed, including a single network request across rapid typing and reuse of the completed autocomplete query by the results page. Verified keyboard selection, history clear, URL state, sorting/filtering, tab navigation, cursor deduplication, errors/retry, Escape/focus restoration and 390px mobile overflow.
- Reviewed desktop overlay screenshot; screenshots saved to `.artifacts/search/overlay-desktop.png`, `overlay-mobile.png`, and `results-desktop.png`.
- Dependencies remain explicit: trending, people/series search, ratings/popularity, and artwork are absent from the existing live API. No backend changes or new packages.
