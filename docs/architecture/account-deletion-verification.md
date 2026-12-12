# Account deletion implementation and operating limits

2026-12-12 update: [Phase 05/06 local acceptance](phase-05-06-local-verification.md)
adds runtime/backend/browser evidence and supersedes the applicable unverified
local scenarios below. This record preserves the original slice's historical
checks and boundaries; actual Stripe and deployed infrastructure remain separate.

Date: 2026-12-11. Branch `feature/identity-account-deletion`, based on merged develop `fc25c46` (PR #21). This slice is local implementation; no provider deletion was performed.

## Behavior

Viewer Settings now offers an explicit permanent deletion form with current password and typed DELETE. `DELETE /api/v1/auth/account` requires bearer, live session, CSRF and reauthentication, with shared Redis IP/account limits. Admin accounts are operator managed. Successful response is 202, clears cookies and distinguishes local deletion from pending sandbox cleanup. The client does not automatically retry deletion. A lost response is ambiguous; check whether sign-in still works before resubmitting.

BCrypt comparison is outside the transaction; the current hash and session are rechecked under the account lock. Root synchronous events remove My List, progress and Playback sessions for every profile, mark Billing deleted, then Identity deletes the account with its owned cascades. The same transaction inserts a UUID-only receipt and job. Missing Identity rows immediately fail existing live-session/verified-account checks; late profile/playback writes serialize on the same account lock. Email/reset jobs find no remaining token/account. Email reuse creates a different UUID and cannot inherit the old billing row.

Billing checkout now locks the verified Identity account before its own reservation. Late checkout responses retain provider IDs but suppress hosted URLs for deleted rows. Projection, premium and ordinary cancellation exclude deleted rows. `AccountDeletionParticipant` is an Identity-owned root interface, so Identity imports no Billing internals; the worker calls it outside transactions and marks its receipt complete only after return.

The Billing participant validates sandbox object IDs, checkout client_reference_id/mode and subscription checkout_id metadata. It immediately cancels known subscriptions, recovers a missing checkout reference conservatively, expires open checkout, handles a completed checkout's subscription, and confirms terminal provider state before writing provider_closed_at. Replays do not restore membership. No price gate prevents closing an otherwise owned sandbox subscription whose price changed.

## Ambiguous checkout and recovery

The provider create key and original expiry are retained. Recovery replays the original create only within 23 hours from reservation. A missing provider ID, elapsed expiry or missing webhook is never taken as proof that no subscription exists. Stripe may prune API v1 keys after 24 hours; an old reservation, changed configuration/payload, a never-issued create with an expiry now too close/past, a cached provider failure or repeated outage can leave cleanup pending for manual reconciliation. Normal checkout also returns 503 rather than replacing an expired Free reservation with a missing session ID. This favors retaining recoverable ownership over creating a potentially orphaned subscription.

Existing queue default is three attempts. A failed job does not restore the account; receipt completed_at stays null. There is no automatic infinite retry, user receipt polling, provider customer deletion or deadline guarantee.

Operator procedure (documentation only; not executed):

1. Inspect pending receipts and deletion jobs using UUID only. Compare Billing's retained checkout_id, checkout_session_id, subscription_id, original expiry/reservation and provider_closed_at. No password, email or signature is required.
2. Fix provider configuration/outage first. For a missing session ID, reconcile through the Stripe **test-mode** dashboard/provider records using the exact attempt UUID as client_reference_id and subscription metadata. Verify all associated services; do not invent an ID or infer absence from age. If a session is found, record only its validated session ID on the matching deleted Billing row; the worker will retrieve and validate ownership before mutation. Past the recovery window, do not reset checkout_reserved_at or replay creation under a fresh key.
3. Requeue only the matching **failed** `identity.delete-account` job after reconciliation, preserving its existing payload/deduplication identity. In an operator-controlled transaction, set status=queued, attempts=0, available_at=clock_timestamp(), completed_at=NULL and last_error=NULL; require status=failed and the exact job UUID/type. Do not touch a processing claim/lease. Repeating enqueue with the original deduplication key does not redrive a failed job.
4. Confirm provider_closed_at and Identity receipt completed_at only after the worker succeeds. If provider absence cannot be conclusively established, retain pending and resolve manually; never set completion timestamps just to clear the queue. No automatic operator override for a provably never-created checkout is included.

## Privacy and rollout

Public `/privacy` and the footer explain local data, provider processing and retained UUID/job/billing references, logs/delivered email/backups. There is no automated retention deadline, privacy contact address, certification or full provider erasure claim. `/account-deleted` reports acceptance only when reached from a successful response; direct visits use conditional copy.

Apply V17/V18 and deploy the new API/worker together, draining older API processes before enabling account deletion. An old checkout implementation lacks the Identity lock and deletion fences; mixed versions can reinsert billing rows after deletion or overwrite tombstones. Old workers lack the deletion handler and must not claim these jobs. Rollback requires coordinated disablement/draining and preservation of queued deletion work; schema-only rollback does not undo irreversible local deletion.

## Checks actually run

- Production backend: `./mvnw.cmd -B '-Dmaven.test.skip=true' package` â€” BUILD SUCCESS. Tests and test compilation explicitly skipped.
- Frontend: `npm.cmd run lint`, `npm.cmd run build` â€” exit 0. Existing large hls chunk advisory remains.
- OpenAPI syntax lint â€” no issues. Local Stripe dependency subset syntax lint â€” no issues. Account deletion collection structural lint â€” five examples, zero errors/warnings.
- Fresh independent read-only design and implementation review ? no Critical, Important or Minor findings. Runtime/provider/browser checks were explicitly outside this review, and bounded/manual recovery remains the documented operating choice.
- `git diff --check` â€” no whitespace errors.

No new tests/assertions were added and no tests, browser checks, API requests, provider calls or simulations were run, per developer instruction. Compilation/lint does not establish runtime security, SQL migration correctness, concurrency behavior, at-least-once recovery or Stripe-version compatibility. Keep Phase 06 acceptance open pending those checks. Postman CLI 1.75 lacks `status`; signed-in organization-wide discovery was unavailable. Existing local contracts and official provider documentation were used; no cloud workspace was created, rebound or published.

## References

[Design](../superpowers/specs/2026-12-11-account-deletion-design.md), [implementation plan](../superpowers/plans/2026-12-11-account-deletion.md), [saved request examples](../../postman/collections/account-deletion/README.md).

Provider operations: [checkout expiration](https://docs.stripe.com/api/checkout/sessions/expire), [immediate subscription cancellation](https://docs.stripe.com/api/subscriptions/cancel), [API v1 idempotency and retention window](https://docs.stripe.com/api/idempotent_requests). Dependency subset extensions are documentation only, not simulation/live evidence. Adapter remains pinned to `2025-06-30.basil`.
