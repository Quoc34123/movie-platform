# Admin Upload interface

Operational update (2026-12-22): [video performance verification](media-performance-verification.md) documents multipart upload progress, cancellation and source-verified resume in the media library. Historical verification below predates those changes.

2026-12-12 update: [Phase 05/06 local acceptance](phase-05-06-local-verification.md)
adds runtime/backend/browser evidence and supersedes the applicable unverified
local scenarios below. This record preserves the original slice's historical
checks and boundaries; actual Stripe and deployed infrastructure remain separate.

Date: 2026-12-10. Branch: `feature/media-admin-upload`, based on Billing commit `5245bef`.

## Operation

Sign in as a provisioned ADMIN, then open **Upload studio** in navigation or `/admin/uploads`. Supply an existing movie UUID (including a draft) and a legal MP4 from 1 byte through 1 GiB. The page creates a ten-minute grant, sends the source directly to storage and confirms it with the backend. Progress is shown as operation stages, not byte percentages. Existing worker scheduling advances uploaded sources through processing to ready/failed.

Save the displayed asset UUID before leaving. **Load asset** restores inspection after reload; **Refresh asset** retrieves the current server state. Failed or abandoned assets need a new upload. If a transfer or completion response is lost, check the asset and use **Confirm uploaded source** before creating a replacement. Create-only storage prevents overwriting input; an incomplete PUT is never automatically confirmed. Navigation aborts a pending transfer. Sources and signed URLs are never saved in browser storage.

Only ready assets offer **Open preview**. Native HLS is used where available; other supported browsers load hls.js on demand. Each preview uses the existing scoped HttpOnly cookie, accepts only same-origin HLS manifests, and stops at the grant's expiry. Open preview again to request a fresh grant. The Vite `/media` proxy routes through the existing public gateway for host development.

## Verification

Executed in this worktree:

- `cd frontend; npm test`: 43 tests passed across eight files, zero failures.
- `npm run lint`: passed.
- `npm run build`: TypeScript and production bundle passed. Vite reports the lazy hls.js chunk over 500 kB (about 579 kB / 181 kB gzip); it is loaded only for preview without native HLS.
- `npm install hls.js`: dependency audit reported zero vulnerabilities.
- `git diff --check`: passed.
- Independent whole-branch review: no confirmed important bugs; added coverage for preview disposal/expiry/fatal failures, navigation during grant creation and transfer, and unsafe file/grant/header inputs after minor review feedback.

Tests exercise credential isolation for signed PUT, browser-owned Content-Length, size/type/expiry validation, safe errors, bearer/CSRF and expired-access refresh; upload/confirmation recovery; Viewers denied through the actual route; Admin navigation; native and hls.js lifecycle, expiry, manifest destination restrictions and abort on navigation. API/storage calls and player/media decoding are controlled fixtures. jsdom 29's internal FileList constraint validation does not observe user-event's installed `files` property; upload tests bypass that native form check and exercise application file validation explicitly.

No backend API contract changed. Existing backend authorization, CSRF, object verification, worker and gateway behavior are covered by their earlier records; the backend suite was not rerun for this UI slice. Browser decoding, real signed PUT/CORS, a complete upload-to-HLS-preview browser flow, and deployed HTTPS remain unverified. Storage must allow the actual frontend origin and signed PUT headers. Real Stripe sandbox checkout remains a separate open acceptance item. Phase 05 is not fully accepted by these UI tests.

References: [design](../superpowers/specs/2026-12-10-media-admin-upload-design.md), [plan](../superpowers/plans/2026-12-10-media-admin-upload.md), [upload API evidence](media-upload-verification.md), [HLS evidence](media-hls-verification.md), [private delivery evidence](media-private-delivery-verification.md), [hls.js native fallback and embedding](https://github.com/video-dev/hls.js#embedding-hlsjs).

## Backend CI lease fixture correction

The initial push's [Backend CI run](https://github.com/Quoc34123/movie-platform/actions/runs/48547801550) failed in `MediaProcessingTests.publisherBlockedAcrossLeaseExpiryCannotPublishGarbage`, while the PR run for the same commit passed. The fixture calculated asset and attempt deadlines with separate `clock_timestamp()` calls. Waiting for the earlier asset deadline did not guarantee expiry of the later attempt deadline, so garbage collection could correctly return nothing.

Reproduced locally by temporarily widening that interval to two seconds for the asset and five seconds for the attempt: the same final garbage assertion failed (one test, one failure). Removed that diagnostic timing change. The fixture now copies the asset deadline into the attempt, matching `claim()`'s production transaction, and explicitly asserts equality before the concurrency scenario. The actual blocked publisher, expired-publication denial and garbage assertions are retained.

`cd backend; .\mvnw.cmd -B "-Dtest=MediaProcessingTests" test` passed all six tests with zero failures/errors/skips after the correction. Production code and CI gates are unchanged; full checks run again on the updated PR.
