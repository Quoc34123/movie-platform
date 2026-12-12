# Free viewer trailer implementation

2026-12-12 update: [Phase 05/06 local acceptance](phase-05-06-local-verification.md)
adds runtime/backend/browser evidence and supersedes the applicable unverified
local scenarios below. This record preserves the original slice's historical
checks and boundaries; actual Stripe and deployed infrastructure remain separate.

Date: 2026-12-11. Branch `feature/playback-free-trailers`, stacked on `521e21f` (`feature/activity-watch-progress`, PR #20 was open with green CI when this slice started). Review this slice against that base, not against develop before PR #20 is integrated. The work does not merge either PR.

## Operation

Admin Upload now selects **Full film (Premium)** or **Trailer (Free)**. Upload a separate legal trailer clip for the latter; the system does not trim the full source or infer a trailer from duration. Classification is an administrator responsibility and controls access. Stored type is visible on inspection and cannot be edited through the API. Existing upload size/expiry, private storage, transcoding, cleanup and Admin preview flows apply to both kinds. Existing assets and clients default to FULL.

Film detail links to **Watch trailer (Free)** at `/watch/{movieId}?mode=TRAILER` and to Premium full-film playback. Trailers require a verified authenticated account, owned profile and published ready trailer source; they do not require Premium. FULL still requires verified email and current Premium. No anonymous playback is added. Unknown modes or explicit invalid/deleted/foreign/empty profile parameters show an error before a player mounts; only an absent profile parameter defaults to the first owned profile. Changing profile preserves mode; changing mode/profile/movie tears down the old player/recorder and closes its session through the lifecycle queue.

Both modes use 120-second leases, sixty-second renewal and at most two active login-session slots per account. A login has one current selection. Switching mode replaces its playback UUID. Source selection is strictly kind-specific: no fallback from a missing trailer to a full film, or from a missing full film to a trailer. Missing/unready requested sources return 404; invalid input uses 400 and Free FULL requests remain 403. Start/renew responses include the server-bound mode. The client checks response mode before displaying or renewing a player, including compatibility with old FULL responses.

## Boundaries and persistence

V15 adds Media-owned `kind` (FULL/TRAILER, FULL default), plus a latest-ready source index. V16 adds Playback-owned `mode` with the same constrained values/default. Both follow V14 from PR #20. Root playable metadata carries kind; Media provides separate latest-ready FULL and TRAILER lookups. Source kind is set only on Admin upload creation, never by a viewer's mode or asset choice. No cross-module SQL/FKs or new module dependency is introduced. Legacy Java fixture constructors are retained; frontend fields are additive/optional for older FULL responses.

Start, renewal and every media object authorization check mode/kind/movie binding, live Identity session, verification, profile ownership, publication and readiness. FULL also checks current Premium. Existing viewer signatures still bind asset/generation/session and expire; a trailer capability cannot authorize a different full-film asset. Gateway authorization still precedes cache delivery and originals remain private. Admin preview keeps its independent existing capability semantics.

TRAILER starts emit no Activity progress event and return null writeEpoch. Checkpoint authorization rejects a TRAILER session with 404. The trailer UI does not load or instantiate a progress recorder and never resumes from full-film history. It leaves existing full-film progress/Continue Watching rows intact. Switching away from an existing full player can still flush that full player's final checkpoint before its close, as before.

[OpenAPI 1.13](../../backend/src/main/resources/static/api/v1/openapi.json) extends upload input/asset output with kind and playback input/output with mode. Missing/null input kind/mode means FULL; unknown values are rejected. Existing bearer, CSRF and no-store behavior remains. The ten [saved request examples](../../postman/collections/free-trailers/README.md) chain variables without assertions; they describe intended Free start/renew/close and denial operations and have not been executed. CI adds collection lint only.

## Verification

- Production backend `mvnw -B -Dmaven.test.skip=true package`: exit 0, BUILD SUCCESS. No test source compilation or test execution.
- Final frontend `npm.cmd run lint`: exit 0 with no warnings. `npm.cmd run build`: exit 0 (`tsc -b && vite build`); existing lazy hls.js chunk-size warning above 500 kB remains. These checks include the explicit-profile validation fix.
- `postman spec lint ... --issueType=syntax --no-report-events`: exit 0, no issues. `postman collection lint postman/collections/free-trailers -f warning`: exit 0, ten examples, zero errors/warnings. No HTTP requests were sent.
- Fresh read-only design check found no missing decisions. Independent branch review found explicit invalid profile URLs could silently choose a different profile; the fix rejects them before mounting Playback. A separate fix pass confirmed the change and found no further actionable issue by inspection.
- `git diff --check`: exit 0.

Per the session instruction, no tests/fixtures/assertions were added and no tests, API requests, browser playback or gateway scenarios were run for this slice. Prior green PR #20 CI is baseline evidence, not proof of these trailer changes. Raw local compilation/lint output is in ignored `.artifacts/free-trailers/`.

## Remaining acceptance and rollout

Runtime migration/rollback, Free-to-FULL denial, source selection and live revocation, forged/cross-asset cookies, warm-cache authorization, concurrent devices, progress isolation, browser teardown/decoding and Admin clip upload/processing remain unverified. Combined Phase 06 acceptance entries stay open. Account deletion/privacy, Redis progress write-behind, real Stripe sandbox, deployed delivery and load targets remain later work.

Deploy kind-aware readers on both API processes before creating ready TRAILER assets. Older versions ignore kind when choosing a latest full source and can select a new trailer for Premium users. Rolling back to such a version requires a coordinated source/data procedure or retaining kind-aware selection; simply leaving the new columns unused is insufficient for correct full-film selection. No such deployment/rollback was performed here.

References: [design](../superpowers/specs/2026-12-11-free-trailers-design.md), [plan](../superpowers/plans/2026-12-11-free-trailers.md).
