# Account deletion and privacy

## Intent and scope

Complete the next Phase 06 implementation slice: a Viewer can permanently delete their account from Settings, immediately lose access on every device, and have a durable worker close their Stripe sandbox service. Public Privacy copy explains the actual data lifecycle. English UI and errors; sandbox payments only. Admin deletion is operator managed and returns 403 here because shared catalog and upload ownership need a separate policy.

These are implementation choices made by the implementer under the existing roadmap, not newly supplied product requirements. No new infrastructure or dependencies. Existing linked worktree, new branch from develop. No push, PR or merge in this slice.

## Contract and local transaction

`DELETE /api/v1/auth/account` requires a live bearer session, existing same-origin cookie/header CSRF, current password (1–72 characters, existing password validation), and exact `confirmation: "DELETE"`. Rate limit by IP and account UUID using existing Redis limits; Redis outage fails closed. Wrong password/confirmation returns 400 so the client does not retry a destructive request as an authentication refresh. Missing/revoked bearer returns 401, Admin 403, rate limit 429, unavailable dependency 503. Success 202 returns `{message, providerCleanup: "pending"}` and clears refresh/CSRF cookies. Never automatically retry this endpoint in the frontend. A lost response is ambiguous: tell the user to sign in to check whether the account remains; do not claim success on a network error.

Check BCrypt outside the transaction, then lock the Identity account and recheck the hash and live session. Publish synchronous root-contract deletion events and one ProfileDeleted per owned profile. Existing Activity and Playback listeners remove profile data in this same transaction. Remove the account; Identity-owned FK cascades erase profiles, audit entries, sessions, refresh hashes, email tokens and encrypted deliveries. Missing account joins already fail authentication/verification/live-session checks and profile locks. Outstanding email jobs become no-ops. Registration may reuse the email as a new UUID; old jobs and billing references cannot attach to the new account.

A durable Identity deletion receipt contains only UUID and requested/completed timestamps, without an account FK. Enqueue `identity.delete-account` with only `accountId` in the same transaction. No provider request inside any database transaction. Any synchronous listener or enqueue failure rolls everything back. Receipt does not mean provider completion.

## Module contracts and checkout races

Identity exposes `AccountDeletionRequested(UUID accountId)`, `AccountDeletionParticipant.erase(UUID accountId)` and `boolean ActiveAccounts.lockVerified(UUID accountId)` (MANDATORY transaction, locks the existing account and returns whether it is verified). Billing denies checkout on false, implements the participant and listens synchronously to the event. Identity's worker resolves participants lazily through the Identity-owned interface; Identity imports no Billing implementation.

Billing retains its account row as a minimal routing tombstone: deletion_requested, provider_closed_at, checkout attempt UUID/expiry, checkout session/subscription IDs. It clears hosted URL, disables premium and ordinary cancellation/projection updates immediately. Checkout reservation locks verified Identity first, then Billing; deletion takes the same order. No checkout can reserve after deletion. After a remote create, persist its ID even if deletion raced, clear/suppress its URL when deleted, and never return a new usable grant after observing the deletion marker. An already delivered hosted URL is closed by the worker.

Retain the original attempt and expiry for ambiguous remote creation. If session ID is missing, replay the existing stable idempotency key and exact checkout request within a conservative 23-hour window from the reservation (existing rows backfill from updated_at). The original expiry and current configured price/payload must still match; errors leave cleanup pending. Never reset the attempt on a deleted account, never infer absence from missing ID, elapsed expiry or webhook absence. A never-issued or unresolved old request can require operator reconciliation rather than false completion. After the recovery window, do not replay creation; leave pending for operator action. Existing retry exhaustion also requires operator action, without restoring access.

Normal checkout must also refuse to replace an expired Free reservation whose provider session ID was never recorded (503). Otherwise a later deletion could lose an older subscription reference. This conservative case requires reconciliation before starting another checkout.

## Provider cleanup

Before replaying an unknown session, cancel a known subscription immediately when possible. Validate every provider object is sandbox and belongs to the retained attempt. Retrieve the known checkout: an open checkout is expired, then retrieved again; complete requires a valid subscription ID, which is canceled immediately and read again; expired is terminal. Cancel both stored and checkout-discovered subscriptions if different, validating their checkout metadata. Subscription terminal states are canceled or incomplete_expired. Cancellation must not depend on the subscription still having the current price; unsupported prices must still be closable if ownership matches. Use DELETE subscription with no invoice/proration request; no real payments/refunds/customer deletion. No provider customer/invoice/receipt erasure promise.

Only mark Billing provider_closed_at after all known/possible services are confirmed terminal; repeated/stale jobs are idempotent. Late webhooks cannot regrant access or overwrite a deleted tombstone. Retain references for operator recovery; jobs use bounded existing retries. Identity marks its receipt completed only after all participants return successfully. A crash after provider closure is recovered by retrying the participant. External calls occur outside transactions.

## UI and privacy

Settings exposes an explicit Viewer-only deletion section, describes irreversibility and asynchronous sandbox cancellation, links Privacy, and requires password plus typed DELETE. Disable controls while pending, clear password after every attempt, and clear in-memory account/access on 202. Show a dedicated acceptance screen explaining local deletion vs pending provider cleanup. No public receipt/status lookup or secret receipt token.

Public `/privacy` with footer link explains email/password hashes/profiles, sessions and email delivery, My List/history, sandbox provider references, operational logs/backups, and providers. Local Viewer data is removed on acceptance; UUID receipts, job routing data, billing/event IDs and operator-controlled logs/backups remain. No automatic retention deadline, GDPR certification, complete provider erasure, or guaranteed cancellation timing is claimed. Retention automation and operational contact details remain future deployment work.

## Evidence boundaries

Developer instruction prohibits adding/running tests unless requested. This slice adds no tests/assertions or simulations and executes no API/provider calls. Use production Maven compilation, frontend lint/build, OpenAPI/Postman structural lint and a fresh read-only review. Keep runtime/concurrency/Stripe/browser acceptance open in the roadmap. Saved HTTP examples have no assertions and must never be run against a real account inadvertently.

## Primary provider references

- [Expire a Checkout Session](https://docs.stripe.com/api/checkout/sessions/expire): only open sessions can be expired; retrieve again on retry/race.
- [Cancel a subscription](https://docs.stripe.com/api/subscriptions/cancel): DELETE cancels immediately; provider data is retained.
- [Idempotent requests](https://docs.stripe.com/api/idempotent_requests): v1 POST keys may be removed after 24 hours; GET/DELETE do not need idempotency headers. Keep the adapter pinned to `2025-06-30.basil`; these new calls are unverified against that sandbox version.
