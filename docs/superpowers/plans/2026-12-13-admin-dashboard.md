# Administration dashboard

Build within the existing isolated feature workspace; preserve all prior uncommitted features. React/TypeScript/Router/CSS Modules and existing UI primitives remain unchanged. No new dependencies or backend endpoints.

1. Add typed authenticated admin catalog reads through IdentityClient, retaining token refresh and no-store requests. Load bounded cursor pages with abort/stale protection; totals are labelled as loaded lower bounds when truncated, and catalog charts explicitly describe their dataset. Never use viewer billing APIs as global metrics.
2. Build AdminSidebar, AdminTopbar, AdminPageHeader, StatCard, ChartCard, DataTable, DateRangePicker, StatusBadge and TableToolbar. Desktop collapse, mobile drawer, breadcrumbs, accessible global navigation/catalog search, admin profile and honest unavailable notification panel.
3. Replace legacy AdminLayout with role-guarded shell. Preserve guest/viewer denial and existing upload route. No admin reads before an authenticated ADMIN is known. Handle expired/forbidden data responses without stale private content.
4. Overview: real catalog movie/genre counts, recent movies and genre distribution; explicit unavailable states for user/revenue/subscriber/viewing/series metrics and six requested analytics categories. Date ranges only filter the timestamped catalog dataset, never imply unsupported global analytics.
5. Working Movies and Genres tables (search/sort/pagination), media library linking to existing asset inspection/upload, and dedicated capability pages for series/episodes/users/subscriptions/transactions/analytics/settings. These explain missing APIs rather than display false records or controls.
6. Tests first: role gating, bounded pagination, failed reads, search and table sorting, date filtering, no invented metrics. Run focused regression tests, typecheck, lint, build; independent scoped review; production browser desktop/mobile checks and deploy frontend.

Files: services/admin.ts, services/identity.ts; features/admin/{AdminShell,AdminContext,AdminPages,AdminComponents,AdminSearch,Admin.module.css,Admin.test}.tsx; App and Layout routing. Existing media upload business logic remains intact.

Known dependencies: aggregate metrics, transaction/admin-user feeds, TV/season APIs, admin notifications, editable deployment settings and event audit feeds are absent. Read-only catalog workspaces do not claim to implement additional CRUD workflows.

## Verification and deployment

- 26 tests passed in Admin, App, Layout and IdentityClient suites (`.artifacts/admin-regression-verified.log`). Coverage includes role denial without admin requests, bounded cursors/completeness, repeated-cursor rejection, UTC date boundaries, aborted reads, table sorting and server authorization denial.
- TypeScript and ESLint with zero warnings passed (`admin-types-final.log`, `admin-lint-final.log`); production Vite build passed (`admin-build.log`). Existing large-bundle advisory remains.
- Independent review found a concurrent refresh-cookie rotation bug when two catalog requests receive 401. Added a failing regression (two refreshes) then shared one in-flight refresh and reused an already-replaced token for delayed 401 responses. Regression passes; reviewer confirmed the fix.
- Production-build browser checks passed at 1440/1024/390px (`admin-browser-verified.log`): navigation, sidebar/mobile drawer, real cursor-shaped catalog fixtures, search, inspect dialogs, date filters, error retry, guest/viewer denial, server403 and expired-session login recovery. No horizontal page overflow or JavaScript errors. Browser API fixtures are explicitly simulated; no production user/payment mutations were performed. Screenshots in `.artifacts/admin/`.
- Web image deployed to `http://localhost:8080/admin`, HTTP200 and container healthy. Actual access requires an existing ADMIN account; no account was promoted and no backend code changed.
