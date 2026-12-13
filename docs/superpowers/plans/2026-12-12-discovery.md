# Shared catalog discovery

Implement the requested Movies, TV Series, Discover and Genres views within React Router and the existing cinematic design system. Preserve backend contracts and authentication.

1. Add a typed URL query model and tests for conjunctive filtering, stable sorting, missing metadata and invalid values.
2. Share the development-only cinematic fixtures; enrich them with clearly fictional discovery metadata. Production must not bundle these fixtures.
3. Build reusable cards/grid/carousel/genre cards, filter controls, sorting and removable chips. Use accessible native selects and the existing Drawer.
4. Connect live genre filtering and cursor pagination, abort obsolete requests and deduplicate pages. Client filters and sorting apply to loaded records; explicitly report this scope. Unsupported metadata controls stay disabled with explanations. TV requires a future series API.
5. Register routes, implement responsive banner/grid/list and mobile filter drawer. Preserve URL state on view/filter changes and browser navigation.
6. Verify lint, TypeScript/build, relevant unit and integration tests, desktop/mobile browser interaction and preview network isolation. Record limitations and preview links.

Acceptance: filters actually change results, chips remove URL criteria, clearing retains preview/view, load-more remains available even when loaded records have no matches, failures retry, obsolete requests never append into another genre, and development IDs never reach playback/account APIs.

## Verification

- Implemented the four shared views and `/discover` alias; all seven requested reusable components exported in DiscoveryComponents.
- Discovery model/UI and catalog regression suite: 13 tests passed. Final discovery-only rerun after empty-state changes: 5 tests passed. App/home regression tests also passed in the broader run; the catalog test's stale homepage selector was corrected and its suite rerun successfully.
- Full ESLint and TypeScript/Vite production build passed. Existing hls.js chunk-size advisory remains.
- Edge browser checks passed for all routes, compound filters, sorting, view and URL history, genre query preservation, preview write isolation, drawer interaction and 390px overflow. Screenshots: `.artifacts/discovery/desktop.png` and `mobile.png`.
- Confirmed production JavaScript contains no cinematic development fixtures.
- API dependencies remain as described above: full-catalog server sorting/facets, series, artwork and extended metadata. Frontend does not claim unavailable live capabilities.
