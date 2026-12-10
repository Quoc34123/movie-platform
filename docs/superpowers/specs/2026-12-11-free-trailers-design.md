# Free viewer trailers

Continue Phase 06 with separately uploaded trailer clips. Branch from `feature/activity-watch-progress` (`521e21f`, PR #20 currently open with green CI), preserving its V14 migration and progress interfaces. This is a stacked local branch; do not merge/push/create PR without the user's later request. Existing linked worktree is already isolated. Implementation choices below are builder defaults under the ongoing roadmap request.

## Classification and operation

Admin Upload gains a source-kind select: FULL (default) or TRAILER. A trailer must be a separate legal MP4 clip; this feature does not cut a timed section from a full film. Admins are trusted to choose the correct source type. V15 adds Media-owned `kind` constrained to FULL/TRAILER with FULL default for old rows/clients. Kind is set at creation and cannot be changed through the API; recovery/preview returns the stored kind. The existing private upload/transcode/cleanup and Admin preview paths support both kinds. Same 1 GiB upload bound and HLS processing limits apply. Published status remains a separate Catalog decision.

V16 adds Playback-owned `mode` FULL/TRAILER, default FULL. Playback start accepts optional mode; missing means FULL. Session response adds mode. A verified signed-in Free or Premium account may start a TRAILER for an owned profile and a published movie with ready TRAILER asset. FULL still requires verified email and current Premium. No anonymous playback. Reuse the 120-second lease, sixty-second renewal, JWT sid identity, CSRF and no-store policies. At most two active login-session slots per account for either mode; one current selection per login. Changing mode replaces its session UUID. Select latest ready asset only within the requested kind, never fall back between kinds; unavailable kind returns 404. Unknown kind/mode returns 400.

Renew and every media object authorization recheck current Identity login, verification, ownership, publication, ready source and exact mode/kind binding; only FULL checks Premium. Tokens still bind asset/generation/session and retain the separate viewer signing domain. A trailer cookie cannot authorize another asset/full film. Existing scoped HttpOnly cookies, cache authorization, private originals and Admin capabilities remain unchanged. Client mode or JSON never grants access without server-bound source classification.

TRAILER starts publish no PlaybackStarted progress event and return null writeEpoch. Trailer progress authorization denies with 404. Starting trailers does not reset an existing full-film progress row or put the trailer into Continue Watching. Starting a trailer on a login replaces that login's previous full-film session, so its old checkpoint/grant fails normally. Full starts preserve the exact-start epoch behavior from PR #20.

## Contract and UI

Extend the existing OpenAPI/upload DTOs additively: UploadInput.kind, MediaAsset.kind, PlaybackInput.mode and PlaybackResponse.mode. Missing kind/mode defaults to FULL; null treated as absent. Preserve old Java fixture constructors where fields are appended. Media root facade gains latest-ready trailer lookup and a kind on playable metadata. No cross-module SQL/FKs or dependency cycle. Live policy validates source.movieId and kind against the bound session. PostgreSQL remains authoritative for device capacity.

Movie detail offers Watch trailer (Free) and Watch with Premium. Both route to Watch; trailer uses `?mode=TRAILER`. URL mode and profile are validated against known values/owned profiles. Invalid mode shows an explicit error rather than silently selecting a different mode. The route preserves mode when changing profile and keys its Playback component by mode/profile/movie. Trailer title/start button/player label clearly say Trailer, with no Premium requirement message or progress recorder. Full mode retains resume/checkpoints. Shared player renewal/disposal and lifecycle queue apply to both. Pricing and feature copy describe verified Free trailers and Premium full films.

## Scope and verification

Use brainstorming builder check, written plan and inline execution, then one fresh whole-branch review/fix pass. Session instruction forbids adding/running tests unless explicitly requested: do not add test fixtures/assertions or execute API/browser requests. Production backend compile/package skips test sources, frontend lint/build and OpenAPI/collection lint provide limited evidence. Save request examples without assertions, unexecuted; add CI collection lint only. Record runtime security/gateway/concurrency/browser acceptance as unverified and keep combined roadmap acceptance open. No new provider or external API is introduced. Existing API changes are additive.

Account deletion/privacy workflow, Redis progress write-behind, browser E2E, real Stripe sandbox and performance remain later work. This slice completes the trailer implementation, not all Phase 06 acceptance.
