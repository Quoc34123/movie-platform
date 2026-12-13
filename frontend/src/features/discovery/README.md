# Catalog discovery

`DiscoveryPage` provides `/movies`, `/tv`, `/browse`, `/discover` and `/genres` using the existing catalog client. Query parameters are `genre`, `year`, `country`, `language`, `rating` (minimum /10), `type` (`movie`/`series`), `popularity` (minimum /100), `sort` (`latest`/`popular`/`rating`/`az`/`za`) and `view=list`. All filters intersect. Clear removes filter criteria while retaining view, sort and preview mode. Browser back/forward restores the controls.

Genre filtering uses the server. Cursor pages are appended and deduplicated; obsolete requests are aborted and discarded. Other filtering and sorting apply to **loaded records**, explicitly stated in the result count and interface. Load more remains available when loaded records do not match client filters. Retry preserves existing records after a later page fails. The API supplies no total count, so no global total or numbered pagination is invented.

The current API provides no series, artwork, country, language, rating or popularity. Metadata controls and sorting that require these fields are visibly unavailable in live mode; TV has an explicit dependency state. Unknown metadata never passes an active metadata filter. Server sort/facets and a series catalog are needed for full-catalog operation. No backend contracts were changed.

In Vite development only, `?preview=cinema` dynamically loads fictional fixtures shared with the homepage, enriched by `DiscoveryDemo`. All requested filters and sorts operate on these records. Preview playback/details open an explanatory dialog, saves are local component state, and fixture IDs never reach account or playback APIs. The fixture import is eliminated from production builds.

`DiscoveryComponents.tsx` exports MovieCard, MovieGrid, ContentFilter, SortDropdown, GenreCard, MovieCarousel and ActiveFilterChips. Cards and carousels reuse the homepage implementations; controls, loading, errors and mobile focus trapping use the shared UI primitives. No new dependencies.

Checks: `npm run lint`, `npm run build`, `npm test -- --maxWorkers=1`, `node tests/discovery.mjs` (development server on 5173, installed Edge). Browser screenshots are written to `.artifacts/discovery` from the repository root.
