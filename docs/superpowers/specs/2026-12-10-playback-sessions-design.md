# Authorized Premium playback sessions

Next Phase 06 prerequisite before Continue Watching: deliver actual private Premium playback with short-lived, revocable sessions. Existing uploads are treated as full films; Free full-film access is denied. Trailer binding, progress/Continue Watching, account deletion and Redis write-behind remain following slices. Do not mark the Free-trailer or progress acceptance criteria complete.

## Contract and gates

- POST `/api/v1/playback/sessions` accepts `{profileId,movieId}`. Bearer and CSRF required. Ownership comes from JWT account/session IDs. Require live verified account, Premium entitlement, owned profile, published movie and a ready/playable asset. Choose the latest ready full source for the movie by createdAt/UUID. Return 201 `{id,movieId,assetId,manifestUrl,expiresAt}`, no-store, plus a scoped HttpOnly/SameSite=Strict cookie (`Secure` under the existing setting). No token or origin URL in JSON.
- POST `/api/v1/playback/sessions/{id}/renew` requires the same JWT account and Identity session, CSRF and all live gates. Return 200 with a new cookie and expiry; expired sessions return 404 and must be started again.
- DELETE the same session path requires bearer/CSRF and closes only that account/Identity session's matching playback session; idempotent 204. Signed cookies may remain until expiry, but every subsequent object request denies closed sessions.
- Missing/foreign profiles or sessions and unavailable/draft movies/assets use safe 404. Verification/Premium denial is 403. Two other active devices produce 409. Missing delivery keys/provider failure maps to 503. Every playback API response including denials is no-store.

## Session/device model

Playback owns V13, with UUID references only. Identity exposes a live-session read facade. One retained row per account/Identity session; an Identity login session is the server's device identity, not a caller-chosen device string. Account row locking through Identity's existing transaction contract serializes creation/renewal with profile deletion and competing devices. At most two unexpired playback rows per account. Starting the same profile/movie/asset reuses the active row; replacement invalidates the old playback UUID. Closed/expired rows for that Identity session are replaced. Logout or entitlement revocation is enforced on the next object request; a stale device slot can occupy capacity for at most two minutes. Synchronous ProfileDeleted deletes its Playback rows in the deletion transaction.

PostgreSQL enforces the device cap even during Redis outage. This is an initial durable implementation, not the future Redis performance design or a measured throughput claim. Session renewal uses wall-clock checks after locks. No progress is accepted or stored in this slice.

## Media boundary

Media exposes a root delivery-grant contract and a root access-policy extension implemented by Playback. Media injects the policy lazily to avoid constructor/module cycles. Viewer tokens have their own v2 shape, signing domain and `movie-viewer` cookie; they bind asset, generation, session UUID and expiry. They cannot be used as Admin preview tokens. Existing Admin preview remains v1 and keeps its independent capability semantics.

Before each cached/origin HLS object, Media verifies gateway/path/token, asks Playback to verify session/asset binding and current Identity-session/verification/ownership/entitlement/publication, then checks ready asset/generation. No authorization cache. A failure never reads content. Originals remain unreachable. Root facades only; no cross-module SQL, foreign keys or Media-to-Playback dependency.

## UI

Movie detail links to `/watch/{movieId}`. Authenticated viewers select an owned profile and explicitly start playback. The player uses native HLS or lazy hls.js with existing bounded buffers; renew every sixty seconds and stop if renewal fails. Renewing the same manifest updates cookie/expiry without recreating the player. A shared frontend queue orders create, renew and close across route/profile changes, including HTTP cookie completion. Stop/unmount disposes the player; late session creation closes inside that queue. A failed close must be retried successfully before starting again. If close cannot reach the API, the two-minute lease bounds retention. No autoplay, browser token storage, progress or resume claims.

## Verification

Real PostgreSQL integration tests: CSRF, verified/Premium/ownership/publication/readiness gates, concurrent two-device enforcement, same-device reuse/replacement, expiry/renewal, forged/cross-session grants, live revocation, profile deletion and no private content read on denial. Frontend player lifecycle/renewal/stale-session tests plus the existing Admin preview suite. Save runnable Postman requests and OpenAPI first, run lint and real packaged HTTP fixture; full backend/frontend checks and independent branch review. Deployment/browser decoding and production/load remain separate acceptance.
