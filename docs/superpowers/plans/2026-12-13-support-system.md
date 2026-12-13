# Customer support and system pages

Goal: finish customer support surfaces using the existing React, TypeScript, Router, CSS Modules and shared UI system. Preserve account, billing and playback behavior.

1. Add typed searchable help topics and Help/FAQ pages, category filters, useful account/billing/playback links and an honest contact section. Repository issues are a public development channel, not a private customer support service.
2. Build an accessible reusable notification inbox with All/Unread tabs, category filter, timestamps and asynchronous read actions with errors. Production has no notification API: explicitly show unavailable status, never fabricate deliveries or unread totals. A development-only fixture route exercises the connected interface.
3. Add Terms and Cookies draft documents; label existing Privacy as an implementation notice, not approved commercial policy. Preserve its deletion and provider cleanup facts.
4. Add 403/404/500/offline/503 recovery pages and a render error boundary. Wire routes, replace legacy support placeholders, add footer cookie link. Recovery routes must remain usable offline without waiting for session restoration.
5. Add behavior tests before implementation for help search, inbox filters/read failures and boundary recovery; then run focused tests, TypeScript, ESLint and production build sequentially. Review changes and inspect desktop/mobile rendering; deploy frontend only.

Files: features/support/{helpTopics.ts,HelpPage.tsx,NotificationCenter.tsx,LegalPage.tsx,SystemPage.tsx,Support.module.css,Support.test.tsx}; App.tsx; layouts/Layouts.tsx; features/identity/AccountPrivacy.tsx. No backend contracts or dependencies change.

Limitations: delivery, persistent notification read state, private support contact and approved legal copy require operator/backend configuration. Do not present these as implemented services.

Validation completed: 17 tests passed across Support, App and Layout suites; TypeScript build and ESLint with zero warnings passed; production Vite build passed (existing large HLS chunk advisory). Browser checks passed on the production build at 1440, 768 and 390px: help search/category/empty reset, preserved typing focus, legal pages, each recovery page, no horizontal overflow, offline event and in-app connection-help recovery, development fixture route excluded. API calls were deliberately returned as 503 to verify these pages remain available during service interruption. Screenshots are in `.artifacts/support/`.

Independent scoped review found wildcard 404 waiting for session restoration. Fixed by matching the same route elements used by Router, and added a stalled-refresh regression test. No other important review findings. Frontend image deployed to localhost:8080; backend unchanged.
