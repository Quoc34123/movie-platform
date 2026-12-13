# Content management using existing contracts

Implement the existing five-field MovieInput contract and catalog CRUD without changing backend APIs. Current catalog has no TV/season/episode model, artwork fields, runtime, release date, cast, slug, country/language/age rating, attachment reassignment or bulk/archive operations. Reflect these capabilities clearly rather than fabricate persistence.

1. Add typed admin movie detail/create/replace/delete calls through IdentityClient. Mutations are not automatically retried. Add schema-aware Unicode validation and a comparator for preflight stale-edit detection.
2. Replace the read-only Movies workspace with cursor-paginated server records (50 maximum), page-scoped search/status filtering/sort, genre/year/created/status columns, explicit poster/runtime unavailable values, row action menus, detail/editor navigation and publication/deletion confirmation. Do not present a local filter as server-wide search.
3. Add new/detail/edit routes and a multi-section form for supported fields. Load genres through their cursor API, validate genre selection/limits and malformed IDs. Reuse unsaved-change protection; prevent duplicate submits; distinguish ambiguous create responses from safe validation failures. On saved mutations invalidate the dashboard catalog snapshot; authorization failures use the admin shell recovery flow.
4. Publish/unpublish reads the current full record before replacing it. Editor preflight detects changed editable fields, while acknowledging the server has no atomic version precondition. Delete removes the catalog entry only, not an invented archive/media cleanup workflow.
5. Media sections link to Upload Studio with validated movie/kind prefill. Show real indeterminate transfer progress and processing stages; no invented percentages or image persistence. Keep existing signed uploads and previews intact. Explain unsupported episodic structures and fields in dedicated capability pages.
6. Tests first for exact payloads, validation, cursor behavior, failure/duplicate safety and publication metadata preservation. Run relevant unit/regression suites, TypeScript, lint/build serially, independent review and browser desktop/mobile workflows against explicit fixtures. Deploy frontend only.

Files: services/{admin,identity}.ts; features/admin/content/*; AdminContext/useAdminData; AdminPages.tsx; App routes; AdminTopbar breadcrumbs; media/AdminUploads.tsx. No credentials in files, no existing catalog records changed for verification.

## Verification

- 45 tests passed in six suites: Content, Admin, App, IdentityClient, AdminUploads and media service (`.artifacts/content-regression-verified.log`). Tests include exact supported payloads/CSRF, no replay after a rejected creation, server cursors, Unicode/year validation, duplicate submissions, ambiguous create outcomes, publication preserving current metadata and stale-edit refusal.
- Independent scoped review found no blocking issue. Atomic concurrent-write prevention remains unavailable because the server has no revision precondition; the editor performs a best-effort preflight comparison.
- TypeScript and zero-warning ESLint checks passed; production build passed with the existing chunk-size advisory.
- Production-build CMS browser test passed at 1440/1024/390px (`content-browser.log`): create/edit/view/publish/unpublish/delete; page cursors; global search opening an older title directly; unsaved edits; stale/ambiguous failures; confirmation error recovery; movie/type prefill into Upload Studio; real indeterminate upload status; authorization. Fixture APIs and fixture storage were used, not live media transcoding or production mutations.
- Updated the existing admin browser regression for detail routes and the new table; it passed (`content-admin-browser-regression.log`). No horizontal page overflow or browser JavaScript errors. Screenshots in `.artifacts/content/`.

Available routes: `/admin/movies`, `/admin/movies/new`, `/admin/movies/:id`, `/admin/movies/:id/edit`. TV/season/episode pages continue to identify their missing backend capability, and unsupported movie fields are explicitly described in the Media section. No fake image upload, archive, bulk action or episodic persistence is implemented.
