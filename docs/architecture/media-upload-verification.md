# Private Media upload foundation

Operational update (2026-12-22): [video performance verification](media-performance-verification.md) documents sixty-minute single PUT grants and the additional resumable multipart flow. Historical verification below predates those changes.

Date: 2026-12-05. This is the first Phase 05 slice: an administrator can upload and verify a private source asset. An `uploaded` asset is not yet transcoded, published or playable. FFmpeg/HLS, Billing, playback authorization and the Admin Upload UI remain later work.

## Contract and operation

The OpenAPI contract defines `POST /api/v1/admin/media/uploads`, `GET /api/v1/admin/media/assets/{id}` and `POST /api/v1/admin/media/assets/{id}/complete`. Existing ADMIN authorization and CSRF protection apply; responses use `Cache-Control: no-store`. Grants last ten minutes, accept only `video/mp4`, and require 1 through 1,073,741,824 declared bytes and an existing movie (including a draft).

Media owns its V9 table and uses the Catalog root existence facade. It generates object keys; callers cannot choose paths. The signed PUT requires the returned Content-Length, Content-Type and If-None-Match headers. Create-only writes prevent a grant from overwriting verified input. Completion performs HEAD outside the database transaction, requires exact size/type and an ETag, and conditionally transitions an unexpired pending asset to uploaded. It is idempotent once uploaded. This verifies storage metadata, not video validity.

The worker has a separate single-thread scheduler. It claims at most ten pending assets older than 24 hours plus ten due abandoned assets per sweep, with a two-minute durable retry lease. Storage DELETE occurs outside database transactions. Failed or interrupted work becomes claimable again. Successful deletes retain an abandoned tombstone and schedule another DELETE after 24 hours: a PUT admitted before grant expiry can finish after the first cleanup. Daily reconciliation catches that late object. Retained tombstones incur daily DELETE requests and database storage; capacity/retention changes need a later operational decision. Uploaded assets are excluded from cleanup.

## Local setup

Compose supplies an internal MinIO endpoint and a separate browser upload endpoint (`MOVIE_MEDIA_UPLOAD_ENDPOINT`, default `http://localhost:9000`). Change the latter when changing the published MinIO port. Run `.\scripts\Initialize-MediaStorage.ps1` after starting MinIO, or use `.\scripts\Seed-Local.ps1`. Initialization creates the private bucket if absent and refuses any existing bucket policy without modifying it. It does not upload the sample into business tables.

Host applications need `MOVIE_MEDIA_ENDPOINT`, `MOVIE_MEDIA_UPLOAD_ENDPOINT`, `MOVIE_MEDIA_REGION`, `MOVIE_MEDIA_BUCKET`, `MOVIE_MEDIA_ACCESS_KEY` and `MOVIE_MEDIA_SECRET_KEY`; see Compose/application configuration. Missing configuration returns a safe 503 for upload operations and does not prevent unrelated APIs from starting. Production storage must use HTTPS, restricted bucket credentials, and no public bucket/custom-domain exposure. Compose root credentials and HTTP endpoints are local fixtures.

## Verification

Executed on this branch: backend `clean verify` passed 125 tests across 27 suites (no failures, errors or skips), including 16 Media tests across four suites. Frontend passed 17 tests, ESLint and production build. OpenAPI syntax, both Media collection lints and Compose configuration validation passed. Private-bucket initialization create/repeat/policy-refusal checks passed. A fresh branch review found no Critical or Important issues; its minor saved-invalid-input coverage gap was addressed with the authenticated collection.

Run backend verification sequentially; a running packaged API can lock its JAR on Windows:

```powershell
cd backend
.\mvnw.cmd -B clean verify
cd ..
.\tests\resilience\Test-MediaStorageInit.ps1
.\tests\resilience\Test-CatalogDiscovery.ps1 -AdditionalCollection postman/collections/media-upload
postman spec lint backend/src/main/resources/static/api/v1/openapi.json --issueType=syntax --no-report-events
postman collection lint postman/collections/media-upload -f warning
postman collection lint postman/collections/media-upload-admin -f warning
```

The Media suites exercise database state/races, authorization/CSRF, metadata mismatches, expiry, provider failure/retry, cleanup leases and competing claimers. Real MinIO tests exercise signed PUT, exact headers, replay/method/type/length tampering, expiry, unsigned read denial, and actual storage pause/recovery. The integration test deletes abandoned input while retaining uploaded input, inserts a late object after the first delete, advances the database retry timestamp and proves the next sweep removes it. This simulates late arrival; it does not hold a socket open for 24 hours.

The storage initialization test uses its own disposable Compose project, checks create/repeat behavior, adds a public policy to its fixture and proves initialization refuses to alter it. The packaged API smoke passed nine saved requests (four Catalog, three Media denial, two authenticated Media validation), immediate rename/unpublish and actual Redis outage/recovery. It uses disposable PostgreSQL/Redis and a test-only administrator, with non-Secure cookies explicitly enabled only for this loopback HTTP fixture. Windows cleanup stops the fixture launcher and child JVM together. No deployment accounts or cloud resources are changed. Evidence stays under ignored `.artifacts/`.

Live Cloudflare R2 credentials, browser CORS/deployed HTTPS, a complete two-API upload flow and FFmpeg output have not been verified. R2 compatibility relies on the documented S3 conditional-write/presign contract; local execution evidence is MinIO. See the [design](../superpowers/specs/2026-12-05-media-upload-design.md) for provider sources and boundaries.
