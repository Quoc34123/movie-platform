# Cinematic frontend implementation plan

**Goal:** Evolve the existing frontend into a cohesive, accessible cinematic streaming experience while retaining working services and account flows.

**Architecture:** React routes and feature components continue to use the existing typed API clients, in-memory access token, React Router and CSS Modules. Shared visual tokens and primitives establish a dark theme; feature pages use real data and explain unavailable capabilities without fabricated content or dead actions.

**Tech stack:** React 19, TypeScript, Vite, React Router, CSS Modules, Lucide, Vitest and Playwright.

## Audit and constraints

- Existing pages cover catalog, film detail, search, account, profiles, watchlist, continue watching, playback, Stripe sandbox and admin media upload. Authentication uses the existing CSRF/refresh client; preserve token handling and playback lifecycle.
- Catalog responses contain titles, synopsis, year and genres, but no poster or backdrop URL. Never associate unrelated imagery with real movies; show a deliberate fallback until the contract supplies imagery.
- No checked-in frontend services for TV series, episodes, notifications, watch history or the requested admin reporting and management areas. Do not invent API behavior. Present absent capabilities honestly and do not claim those workflows are complete.
- Stripe hosts checkout; do not replace the tested sandbox handoff, webhook behavior or cancellation flow.
- Retain pending user changes, use no unnecessary dependencies, respect reduced motion, keyboard access and mobile layouts.

## Phases and checks

1. Design tokens, typography and base controls: update `src/index.css` and feature CSS Modules. Check lint, TypeScript (`npx tsc -b`) and relevant tests.
2. Reusable shell/navigation, loading and empty states: improve shared `App.tsx` and styles without changing auth semantics; test routing and accessible navigation.
3. Home/discovery/search/film detail: use existing catalog data, consistent cards, filters and appropriate fallback imagery; test loading, empty, error and navigation.
4. Playback and account: preserve playback sessions/progress and profile ownership while applying the theme; run playback, activity and identity tests.
5. Subscription: preserve Stripe hosted checkout and cancellation, validate loading/error states and run billing tests.
6. Admin: improve existing upload workflow; surface absent administrative APIs clearly. Test upload and role handling.
7. Responsive/accessibility/performance: verify desktop, tablet, mobile, keyboard, reduced motion and layout; run complete frontend tests, lint and build. Record any unimplemented backend dependencies and visual verification limits.

Run lint, type checking and relevant tests after each implementation phase, and record changes and outstanding issues. Do not mark unsupported workflows complete.

## Progress — 2026-12-12

- Initial theme: `index.css`, `App.module.css`, `CatalogPages.module.css`, `MyListPages.module.css` and `AdminUploads.module.css` now provide initial dark tokens and styling; `App.tsx` and `cinematic-hero.png` introduce original homepage artwork. Existing API clients and checkout behavior are preserved.
- Verification: lint, TypeScript/build, App tests (8), catalog tests (8), and activity/admin upload tests (15) passed. Two App tests timed out under concurrent lint/typecheck load but passed when rerun alone. Vite warns that the existing hls.js chunk exceeds 500 kB; the generated PNG is about 2 MB and requires optimization.
- Remaining: shared responsive navigation, full design system and reusable states, all requested page work, visual/accessibility QA, complete frontend tests and missing backend capability inventory. Initial color overrides are not the completed design system.
