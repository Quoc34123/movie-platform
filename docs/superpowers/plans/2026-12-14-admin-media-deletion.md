# Admin Media Deletion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow administrators to safely remove an uploaded media asset from the Media Library without deleting its movie or allowing an active worker to publish it afterward.

**Architecture:** Add an admin-only idempotent DELETE endpoint that immediately marks an asset unplayable and `deleting`. The worker performs retryable deletion of the original object and generated HLS prefixes after active processing leases end, then keeps a `deleted` tombstone. The Media Details drawer requires confirmation and removes the asset from the current view after the server accepts the request.

**Tech Stack:** Spring Boot, PostgreSQL/Flyway, S3-compatible object storage, React, TypeScript, Vitest, Postman YAML requests, checked-in OpenAPI JSON.

**Spec:** `docs/superpowers/specs/2026-12-14-admin-media-deletion-design.md`

## Global Constraints

- Only authorized administrators may request media deletion.
- Deleting an asset must not delete its associated movie or catalog metadata.
- Revoke playback immediately and prevent a worker from publishing an asset once its state is deleting.
- Cleanup must delete the immutable original object and generated HLS prefix, retry transient storage errors, and retain a tombstone.
- Do not clean a pending upload until its presigned grant expires; periodically reconcile deleted tombstones for late PUT completion.
- Do not expose storage credentials or object keys to the frontend.
- API contract changes must update OpenAPI and saved Postman request artifacts.

## Review Focus

- An active transcode races with delete: endpoint/service and worker tests assert it cannot publish after `deleting` is committed.
- A presigned PUT completes late: cleanup tests assert pending grants expire before the first delete and deleted tombstones are periodically reconciled.
- Object-store failure leaves a deletion pending: cleanup tests assert it retries and does not falsely mark `deleted`.
- Ready assets already have HLS output: storage tests assert both the original and all generated prefixes are removed.
- Repeated DELETE requests or a tombstoned ID: API tests assert idempotent `202` and no duplicate/unsafe work.
- Non-admin or anonymous callers: API tests assert `403`/`401` and the asset remains unchanged.

---

### Task 1: Define deletion lifecycle and database states

**Files:**
- Create: `backend/src/main/resources/db/migration/V23__media_asset_deletion.sql`
- Modify: `backend/src/main/java/com/movieplatform/media/internal/MediaUploads.java`
- Test: `backend/src/test/java/com/movieplatform/media/internal/MediaUploadTests.java`

**Interfaces:**
- Extend media asset lifecycle states with `deleting` and `deleted`.
- `MediaUploads.requestDeletion(UUID id)` changes an existing asset to `deleting`, sets `playable=false`, and returns the current asset; already deleting/deleted assets remain idempotent.
- Asset listings omit `deleting` and `deleted`; detail lookup can return tombstone state for idempotent retry.

- [x] **Step 1: Write failing lifecycle tests**
  - Assert deletion of a `ready` asset makes it unplayable and `deleting`.
  - Assert repeated request for `deleting` or `deleted` leaves the state unchanged.
  - Assert a missing ID maps to `MediaProblem(404)`.
- [x] **Step 2: Run ` .\backend\mvnw.cmd -f backend/pom.xml -Dtest=MediaUploadTests test` and verify the new assertions fail because deletion is not implemented.**
- [x] **Step 3: Add the Flyway state constraint migration and implement `requestDeletion` plus list filtering.**
- [x] **Step 4: Re-run ` .\backend\mvnw.cmd -f backend/pom.xml -Dtest=MediaUploadTests test` and verify it passes.**

### Task 2: Add race-safe asynchronous storage cleanup

**Files:**
- Modify: `backend/src/main/java/com/movieplatform/media/internal/MediaUploads.java`
- Modify: `backend/src/main/java/com/movieplatform/media/internal/MediaUploadCleanup.java`
- Modify: `backend/src/main/java/com/movieplatform/media/internal/MediaS3ObjectStore.java`
- Test: `backend/src/test/java/com/movieplatform/media/internal/MediaUploadTests.java`
- Test: `backend/src/test/java/com/movieplatform/media/internal/MediaStorageIntegrationTests.java`

**Interfaces:**
- `MediaUploads.claimCleanup()` also claims due `deleting` assets only when no unexpired active processing attempt exists and, for pending uploads, after the upload grant expires.
- Successful cleanup deletes the original object and `hls/{assetId}/` prefix, then marks the row `deleted`; failure leaves it `deleting` and schedules retry.
- Deleted tombstones remain eligible for periodic object reconciliation to cover a PUT admitted just before grant expiry.
- Existing processing completion and garbage cleanup remain safe when deletion wins the asset-row lock.

- [x] **Step 1: Write failing tests**
  - Assert active processing attempts block source/prefix deletion.
  - Assert a processing worker cannot publish after the asset becomes `deleting`.
  - Assert cleanup removes original and HLS prefix before marking `deleted`.
  - Assert pending uploads are not cleaned while their grant is valid and deleted tombstones are reconciled later.
  - Assert storage failure leaves state `deleting` and a later sweep retries.
- [x] **Step 2: Run ` .\backend\mvnw.cmd -f backend/pom.xml "-Dtest=MediaUploadTests" test` and verify deletion cleanup assertions fail before implementation.**
- [x] **Step 3: Implement deletion claiming, storage cleanup, retry scheduling, and deleted tombstone update.**
- [x] **Step 4: Run targeted upload, API, processing, worker, S3 and storage integration tests; verify they pass.**

### Task 3: Expose the authorized DELETE API and contract

**Files:**
- Modify: `backend/src/main/java/com/movieplatform/media/internal/MediaUploadController.java`
- Modify: `backend/src/test/java/com/movieplatform/media/internal/MediaUploadApiTests.java`
- Modify: `backend/src/main/resources/static/api/v1/openapi.json`
- Create: `postman/collections/media-deletion/01-delete-asset.request.yaml`

**Interfaces:**
- `DELETE /api/v1/admin/media/assets/{id}` accepts no body and returns `202 Accepted` with `MediaAsset` in `deleting` or `deleted` state.
- Anonymous callers receive `401`; authenticated non-admin callers receive `403`; unknown IDs receive `404`.

- [x] **Step 1: Write API tests for admin success, repeat DELETE idempotency, unknown ID, anonymous, viewer, and CSRF behavior.**
- [x] **Step 2: Run ` .\backend\mvnw.cmd -f backend/pom.xml -Dtest=MediaUploadApiTests test` and verify the new endpoint assertions fail before controller mapping.**
- [x] **Step 3: Add the controller mapping and update OpenAPI and a separate destructive Postman collection.**
- [x] **Step 4: Re-run targeted API tests and Postman OpenAPI syntax lint to verify the contract.**

### Task 4: Add the confirmed delete action to Media Details

**Files:**
- Modify: `frontend/src/services/identity.ts`
- Modify: `frontend/src/features/media/library/MediaDetailsDrawer.tsx`
- Modify: `frontend/src/features/media/library/MediaLibrary.test.tsx`

**Interfaces:**
- Add `identity.mediaDelete(id: string): Promise<MediaAsset>` using `DELETE /admin/media/assets/{id}`.
- The drawer shows a `ConfirmDialog` for non-deleted assets, calls DELETE on confirmation, closes on accepted deletion, and exposes failure feedback without closing.

- [x] **Step 1: Write UI tests for confirmation-before-request, accepted deletion and drawer close, and failed deletion with visible retry/error state.**
- [x] **Step 2: Run the targeted Media Library tests for delete confirmation and failure states.**
- [x] **Step 3: Implement the service method and drawer action using shared `ConfirmDialog`; remove obsolete unsupported copy.**
- [x] **Step 4: Re-run the targeted Media Library tests and frontend production build/typecheck.**

### Task 5: Verify full media deletion behavior

**Files:**
- No additional files unless a failing check requires a scoped fix.

- [x] **Step 1: Run the backend media suite: `-Dtest=MediaUploadTests,MediaUploadApiTests,MediaProcessingTests,MediaProcessingWorkerTests,MediaStorageIntegrationTests,MediaS3ObjectStoreTests`.**
- [x] **Step 2: Run the full frontend suite, lint and build; record the full suite's unrelated failures in the SDD ledger.**
- [x] **Step 3: Run Postman OpenAPI syntax lint and collection lint; both pass.**
- [x] **Step 4: Review `git diff --check` and confirm no user media records or storage objects were deleted during implementation.**
