# Administrator Media Library

Implement a persistent, role-protected media inventory using existing signed MP4 storage/upload/complete/preview operations. Extend the missing inventory contract additively rather than invent client-only global records. No storage credentials, object keys or public asset URLs in inventory DTOs or UI.

## Contract before implementation

GET `/api/v1/admin/media/assets` accepts limit (default20,1–50), before(UUID cursor), kind(FULL/TRAILER), state(pending_upload/uploaded/processing/ready/failed/abandoned), movieId(UUID), q(trimmed<=100, filename or asset UUID substring). Returns `{items:MediaAsset[],nextCursor:string|null}` ordered createdAt/id descending. ADMIN only, no-store, parameterized queries, no storage calls. Existing MediaAsset gains nullable fileName(original basename) and uploadedAt(actual confirmation timestamp). Existing POST uploads gains optional fileName, validated as a basename with <=255 Unicode characters and no control/path characters. Keep older clients compatible. Storage keys remain UUID-derived. Migration adds nullable filename plus list index. No archive/delete/replace/multiple-source/image/audio/subtitle contract is invented.

## Implementation tasks

1. Backend agent owns additive contract, migration, API/store and focused tests; no other files. Frontend parent owns typed reads and UI against this agreed schema. Heavy checks are serialized for host RAM.
2. Build MediaLibraryPage with grid/list, real server cursor pagination, debounced URL search, kind/state/movie filters, loading/error/empty states and accessible status badges using actual enum values. Original filename and actual upload date are nullable, never synthesized as if provided. Protected preview placeholders never request raw storage URLs.
3. Build asset details drawer: fresh metadata, associated movie detail link, refresh, copy UUID only, and explicit private preview request for Ready assets using existing MediaPreview. Clear preview grants and destroy playback on close/asset change. No signed URL is displayed/copied/persisted. Unsupported replace/delete controls are explained without fake actions.
4. Build single-source MP4 drag/drop uploader (1byte–1GiB), movie UUID + FULL/TRAILER selection, original filename, native indeterminate transfer progress and stages, duplicate-submit protection and AbortController cancellation of browser transfer only. Preserve asset reference on failure. Retry confirmation is safe through idempotent complete; never blindly replay signed PUT after an ambiguous result. New source grants require an explicit new upload. No fabricated byte percentages or processing cancellation.
5. Integrate library into admin routes and existing Upload Studio/navigation. Keep legacy /admin/uploads working. Original file names for old uploads may remain unavailable.
6. Run behavior tests, backend contract/security/filter tests, Postman saved requests, typecheck/lint/build, independent scoped review and browser desktop/mobile/upload/failure/role checks. Deploy backend nodes one at a time after migration, then frontend; distinguish fixture storage tests from actual live inventory reads.

Missing capabilities remain explicit: posters, backdrops, episode thumbnails, subtitle/audio uploads, media deletion/replacement, generated thumbnails and processing progress percentage. The actual worker state is shown, not simulated transcode progress.

## Verification and delivery

- Backend `MediaUploadTests`: 15 passed; `MediaUploadApiTests`: 4 passed, PostgreSQL/Testcontainers integration. Validated Unicode basename compatibility, cursor ties/continuation, literal filename and UUID search, limits and filters, admin/viewer/anonymous access, no-store and no storage provider calls/secrets in inventory.
- Frontend media library/uploader, existing upload/client/preview suites: 28 passed. After review corrections, the 7 library/uploader tests were run again and passed, including expiry-safe idempotent confirmation and movie UUID filter.
- TypeScript build, ESLint with zero warnings, production Vite build passed. Existing bundle size advisory remains; no new dependencies were introduced.
- Postman collection lint: 5 requests, zero errors/warnings. Live local application run: 5 requests and 7 assertions passed using an existing admin session with an ephemeral token; no user data or storage objects modified. No remote workspace published. CLI organization lookup unavailable while signed out.
- Independent read-only review identified movie filter omission and an overly strict client expiry check after a lost confirmation response. Both fixed and covered by tests. No additional significant security issues reported.
- Backend nodes updated one at a time, V20 nullable filename/index migration applied, web updated at localhost:8080. Existing uploads and legacy studio remain compatible.
- Browser verification uses intercepted API/storage fixtures, distinct from live API checks above. It covers desktop/tablet/mobile grids and lists, cursor and debounced search, movie filter, details/copy, private preview failure, interrupted upload, confirmation retry and viewer route protection. Screenshots are local `.artifacts/media-library/` artifacts. No live provider upload/transcode is claimed by the browser fixture tests.
- Final browser run passed at 1440, 1024 and 390 pixels with no page errors or horizontal document overflow. The initial browser script used an outdated role-denial heading; its assertion was corrected to the existing `Admin access required` heading. Mobile filter widths were improved after screenshot inspection, rebuilt and redeployed. Final API and web containers are healthy.
