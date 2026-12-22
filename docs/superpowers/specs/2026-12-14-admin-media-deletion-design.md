# Admin media deletion design

## Intent

Let authorized administrators remove incorrectly uploaded media from the Media Library without leaving playable HLS outputs, orphaned source files, or processing jobs that can publish after deletion. Deleting an asset must not delete its associated movie or catalog metadata.

## Goals

- Add an explicit, confirmed delete action to the media detail drawer.
- Add an admin-only, idempotent `DELETE /api/v1/admin/media/assets/{id}` operation.
- Revoke playback as soon as deletion is accepted.
- Coordinate deletion with active processing and retry object-store cleanup safely.
- Preserve tombstone/audit information while removing source and generated media objects.
- Keep deletion failures visible and retryable; never report physical cleanup as complete before storage confirms it.

## Non-goals

- Bulk deletion, movie deletion, replacing media, or deleting catalog metadata.
- Deleting local files from an administrator's computer.
- Immediate cancellation of an FFmpeg process unless the existing worker lifecycle already supports it safely.

## Approaches

1. Synchronously delete the database row and storage objects in the request. This is simple but unsafe: object-store failures can leave orphaned files, and a running worker can recreate outputs or publish the asset.
2. Mark the asset as deleting, immediately make it unplayable, then let the worker perform retryable cleanup after any active processing attempt can no longer publish. Retain a tombstone after cleanup. **Chosen:** this matches the existing asynchronous cleanup patterns and protects against worker/storage races.

## API and UI behavior

- The DELETE endpoint is protected by the existing admin authorization policy, takes no request body, returns `202 Accepted` with the asset's deletion state, and is idempotent for assets already deleting/deleted. Unknown IDs return `404`.
- The Media Details drawer presents a destructive action and a confirmation dialog naming the asset. On acceptance it calls the endpoint, closes/removes the item from the current view, and reports that storage cleanup is pending. Failures keep the drawer open and show a retryable error.
- The regular media list excludes tombstones. A detail lookup for an asset pending deletion may return its state to support safe retries; after cleanup it returns `404`.

## Safety and implementation constraints

- Extend the media asset lifecycle via a database migration; do not delete rows with active processing attempts or rely on direct SQL/object-store operations from the frontend.
- Set `playable=false` before asynchronous cleanup. A worker must not publish an asset once its state is deleting.
- Cleanup must delete the immutable original object and every generated HLS prefix, account for a worker finishing during the delete request, and retry transient storage errors.
- For pending uploads, wait for the presigned upload grant to expire before deleting the original; periodically reconcile deleted tombstones so a PUT admitted just before grant expiry cannot leave a late object behind.
- Preserve the tombstone and its identifiers for referential integrity/audit; do not expose storage credentials or object keys to the frontend.
- Update the OpenAPI contract and the repository's saved Postman request/collection artifacts if present.

## Verification

Cover admin authorization, unknown IDs, idempotency, ready and processing assets, worker publish races, object-store retry behavior, and the UI confirmation/error/success states. Run the relevant backend and frontend suites, formatting/lint and type checks, plus the repository API contract checks.
