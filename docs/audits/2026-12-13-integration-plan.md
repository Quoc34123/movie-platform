# Frontend/backend integration audit plan

Scope: all customer and administrator routes, shared UI interactions and browser-facing APIs in Identity, Billing, Catalog/Search, Media, Playback, Activity and shared infrastructure.

- Inventory frontend interaction call sites and published API operations; exclude development-only demonstrations from production claims.
- Independently inspect identity/billing, catalog/search/CMS, and media/playback/activity against controllers, security rules and OpenAPI. Inspect infrastructure/support/navigation centrally.
- Fix confirmed frontend integration defects without inventing missing backend contracts. Record unsupported product capabilities and backend work separately.
- Run the complete frontend test suite; rerun changed suites, type checking, lint and production build after fixes. Run saved non-destructive Postman requests against localhost and targeted browser checks with explicit fixture/live evidence labels.
- Produce a consolidated report with severity, evidence, coverage limits, working features, missing features and required backend changes. No credentials, tokens, environment contents or private account records in reports.

Heavy checks run serially due to limited host RAM. Live checks do not create payments, upload media, change subscriptions, modify user roles, delete records or send mail. Existing test accounts may authenticate locally; access tokens stay in process memory and are not persisted.

Completion: consolidated findings and evidence are in `2026-12-14-frontend-backend-integration-report.md`. Six defects corrected plus collection scope disclosure; no backend contract changes. Full frontend suite 220 passed, final dialog regression set 63 passed, TypeScript/lint/build passed, 40 actual saved live API requests with 43 assertions passed. Browser checks are explicitly separated from live API evidence in the final report.
