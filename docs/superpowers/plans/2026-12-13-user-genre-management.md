# Administrator user directory and genre management

Preserve React/TypeScript/CSS Modules, shared admin layout, authenticated client and existing identity authorization. The identity backend has no suspension, role-changing or administrative deletion policy/API. Do not enable those actions by reusing self-service endpoints or bypassing the CLI-only administrator provisioning policy. Primary profile name is not a separate legal full name. Subscription and cross-account transaction feeds are unavailable and must be labeled accordingly.

## Additive read contracts before implementation

- GET `/api/v1/admin/users`: ADMIN/no-store, limit default20 (1..50), before UUID cursor ordered created_at/id descending, q trimmed max100 Unicode codepoints literal email/primary profile name substring, role ADMIN/VIEWER optional, verified boolean optional. Returns `{items:[{id,email,role,emailVerified,createdAt,name}],nextCursor}`. Nullable primary name if no profile. Do not expose hashes, tokens, IP addresses or session identifiers.
- GET `/api/v1/admin/users/{id}`: same safe user fields plus `profiles:[{id,name}]`, `recentActivity:[{event,createdAt}]` latest10 from existing identity audit only; no watch history or fabricated billing data. Missing404. Identity row existence is not a suspension-status claim.
- GET `/api/v1/admin/genres/{id}/usage`: ADMIN/no-store `{id,name,associatedContentCount}` exact current movie-assignment count, including draft movies. Missing404. Existing genre create/rename/delete payload remains `{name}` only. No slug/description storage is invented; existing FK409 remains final authority on dependencies under races.
- Additive OpenAPI update; use current project module boundaries. No external provider calls. New directory index only if needed; preserve all existing migrations.

## Execution

1. Backend agent owns read contracts, scoped tests, additive OpenAPI and bounded Maven verification/package. Parent implements frontend independently against these types. Serialize heavy checks for 8GB host.
2. GenreManager server cursor pagination, current-page search/sort accurately labeled, exact usage counts loaded only for bounded visible page; shared table, create/edit dialog, codepoint validation, duplicate submit protection, ambiguous-write recovery, destructive confirmation with fresh dependency check and server409 handling. Slug/description unavailable note. Refresh global admin snapshot after confirmed mutations.
3. UserManager debounced URL server search, role and verification filters, server cursor pagination, derived initials avatar, safe profile display, detail drawer with existing audit events. Explicit unavailable capabilities for subscription/transactions and administrative role/suspension/deletion; no non-functional action controls.
4. Tests first for payload validation, pagination/filter/debounce, create/edit/delete dependencies, duplicate/ambiguous writes, permissions, drawer fields. Run typecheck/lint/build plus relevant existing admin/client tests, saved Postman checks, independent review and responsive browser fixtures. Real local API checks are read-only; fixture mutations never touch users/catalog.
5. Deploy backend nodes sequentially then frontend, verify healthy local route. Report supported scope and unavailable operations honestly.

## Verification record

- Backend: 12 tests passed (new AdminDirectoryApiTests5, CatalogApiTests6, ArchitectureTests1), including authentication/roles/no-store, safe fields, literal wildcard/Unicode search, keyset continuation and limits, exact draft-inclusive genre counts, and restrictive-FK409. Integration fixtures use isolated PostgreSQL/Redis containers. Backend package succeeded with 128MB Maven heap; no external provider calls added.
- Frontend: 41 tests in five suites passed, including management9, existing admin/content/auth client/App regressions. TypeScript, ESLint zero warnings and production Vite build passed. Existing large-chunk build advisory remains. No new dependencies.
- Postman saved collection lint: seven requests, zero errors/warnings. Live reads and browser checks recorded below after deployment; no live mutation is needed for verification.
- Independent review found no critical/important defects. Minor UTF-16 search limit mismatch corrected so the frontend accepts the API's 100 Unicode codepoints. Mutation retries remain blocked after ambiguous writes; no authorization policy or self-service endpoint was broadened.
- Original genre preview-only page was replaced rather than duplicated. Admin users route no longer also maps to the unsupported-capability page. New UI consumes shared controls, tables, drawers and tokens.
- Live localhost Postman run passed seven requests/seven assertions against real authentication/directory/details/filters/genre usage. No user or catalog mutation was sent. Runtime admin token/password were not persisted or exported; remote Postman workspace publication and organization discovery were not performed.
- Both responsive browser scripts passed: new user/genre behavior plus existing global admin regressions, at 1440/1024/390 pixels with no document overflow or page errors. Browser writes use explicitly intercepted fixtures, including genre create/rename/delete, dependencies, raced409, duplicate submission and lost create response. No live mutation or external provider interaction is claimed.
- Backend nodes were deployed sequentially, migration V21 applied and frontend deployed. All API/web containers are healthy at localhost:8080. Final user routes: `/admin/users`, `/admin/genres`. Screenshots are local artifacts under `.artifacts/user-genre-management/`.
