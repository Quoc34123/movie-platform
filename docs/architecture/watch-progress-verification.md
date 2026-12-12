# Watch progress, resume and Continue Watching

2026-12-12 update: [Phase 05/06 local acceptance](phase-05-06-local-verification.md)
adds runtime/backend/browser evidence and supersedes the applicable unverified
local scenarios below. This record preserves the original slice's historical
checks and boundaries; actual Stripe and deployed infrastructure remain separate.

Date: 2026-12-10. Branch `feature/activity-watch-progress`, based on merged PR #19 (`92ce465`).

## Implemented flow

Movie detail opens Premium Watch. Starting a film creates a distinct progress write epoch, even when Playback reuses the same session UUID. The response includes that exact epoch; a history read must match both epoch and session before the frontend enables saving. This prevents two tabs sharing a login from adopting the writer of a later start. The current writer is replaced by each successful start for the same profile/movie. Other devices can keep playing within the device cap but cannot overwrite the new writer's history.

The player restores the saved position once after loading metadata, clamps it to the decoded duration and preserves position on session renewal. A completed film starts at zero. Position snapshots update on media events; checkpoints run nominally every ten seconds and on pause/seek/end. Stop and route/profile cleanup queue the final snapshot before closing the session. The lifecycle queue orders checkpoints with create/renew/close. Failed saves show a warning, retain the last acknowledged position and retry transient errors at the next checkpoint; replaced/revoked writers stop saving until a new start. A separate UI generation identity retains final-save warnings after Stop while discarding old-component responses.

Authenticated viewers open `/continue-watching`, select an owned profile, load more unfinished published films and resume with that profile in the Watch URL. Reading history needs ownership, not Premium; playback still requires verified email and live Premium. Completed films (position >=95% of reported duration) leave the list. Seeking backward saves the latest ordered position. Client reports are convenience data, not trusted proof of viewing.

## Contract and persistence

[OpenAPI](../../backend/src/main/resources/static/api/v1/openapi.json) defines GET/PUT `/api/v1/profiles/{profileId}/watch-progress/{movieId}` and GET `/api/v1/profiles/{profileId}/continue-watching`. Start adds `writeEpoch`; renew returns null for that field. PUT requires JWT account/sid, CSRF, live owned Playback session, current verification/Premium/publication/readiness and matching source/epoch. Missing/foreign resources use 404, replaced writers use 409, invalid input uses 400 and unavailable storage uses 503. All profile responses/denials are no-store.

Sequence must be an exact integer 1..2147483647. Position and duration must be finite, with 0 <= position <= duration <=86400 and duration >0. An accepted newer sequence atomically changes position/duration/completion/timestamp; old/duplicate sequences are ignored with 204. Timestamps come from PostgreSQL. Continue Watching uses bounded raw keyset pagination by timestamp/movie UUID; hidden films can yield an empty page with a next cursor.

Activity owns V14 `activity_watch_progress`. Root Playback contracts expose live checkpoint authorization and a synchronous transactional start event carrying the exact epoch. There is no Playback-to-Activity dependency or cross-module SQL/FK. Identity account locks serialize initialization/checkpoints/profile deletion; Activity cleanup joins profile deletion's transaction. A different asset/generation resets history; an unchanged source preserves the position across starts.

Checkpoints commit directly to PostgreSQL before 204. Acknowledged progress has RPO 0 under Redis outage, subject to configured PostgreSQL durability. There is no Redis buffer or local optimistic saved state. The ten-second cadence is not a hard loss bound: suspended tabs, abrupt termination and network/DB outages can leave arbitrarily old last acknowledged progress. Redis write-behind and measured throughput remain Phase 07.

## Verification scope

The original 2026-12-10 slice followed a no-tests instruction: no tests or runtime
scenarios were run at that time. Existing PR #19 green CI was baseline evidence
only. The later authorized acceptance below supersedes the local happy-path gaps.

- Production backend `mvnw -B -Dmaven.test.skip=true package`: exit 0, BUILD SUCCESS. Production compilation and packaged JAR only; test sources were not compiled or run.
- Frontend `npm.cmd run lint`: exit 0 without warnings. `npm.cmd run build`: exit 0 (`tsc -b && vite build`); the existing lazy hls.js chunk warning above 500 kB remains.
- `postman spec lint ... --issueType=syntax --no-report-events`: exit 0, no issues. `postman collection lint postman/collections/watch-progress -f warning`: exit 0, twelve request examples, zero errors/warnings. No requests were sent.
- `git diff --check`: exit 0. Raw local output is in ignored `.artifacts/watch-progress/`.

The [saved request examples](../../postman/collections/watch-progress/README.md) contain runtime variable chaining without assertions; they have not been executed. CI adds collection lint only. These checks did not publish to a cloud Postman workspace or consult an external consumer graph; the existing Playback response change is additive and local consumers retain compatibility with absent/null epochs by disabling progress saving safely.

Fresh read-only design and branch reviews were performed. Branch review found (1) a same-session start/read race that could adopt another tab's epoch and (2) hidden final-save failures after Stop. The fix returns the exact epoch in start and keeps stopped-generation warning ownership through request completion. These findings were corrected by inspection; runtime regression verification remains outstanding.

## Remaining acceptance

On 2026-12-11 the [local browser journey](viewer-journey-verification.md) passed:
real private video decoding, persisted pause/seek checkpoint, Stop 204, Continue
Watching, two-profile isolation, resume with decoded video at the saved position,
foreign-profile denial, stale epoch conflict and completed-film removal. Its final
database checkpoint is completed, and no playback sessions remain open.

Runtime edge cases, migration/transaction rollback, profile deletion races,
ordering across concurrent devices/tabs, Redis/DB outages, stale UI responses,
periodic timing, final checkpoint failure handling and active/abrupt departure
remain unverified. Real Stripe sandbox, deployed delivery and load targets remain
open, so the combined Phase 06 acceptance stays open. Free trailer binding and
account deletion have separate implementations with remaining runtime acceptance;
Redis write-behind remains future work.

References: [design](../superpowers/specs/2026-12-10-watch-progress-design.md), [plan](../superpowers/plans/2026-12-10-watch-progress.md).
