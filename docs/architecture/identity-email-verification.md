# Identity email verification and recovery evidence

Scope: backend queued email verification/resend and forgot/reset password in Phase 03, based on merged PR #6 (`0adf009`). The [design](../superpowers/specs/2026-12-04-identity-email-design.md) and [plan](../superpowers/plans/2026-12-04-identity-email.md) govern this slice. Frontend/profile HTTP CRUD and production provider provisioning remain future work.

## Implementation and limits

Registration, token hash, encrypted delivery and reference-only job enqueue commit together. Identity owns all email/session/account data. API requests never send SMTP. Verification lasts 24 hours; reset 30 minutes. Resend/forgot invalidate the previous token of the same purpose. Consumption is single-use and purpose-bound; reset changes the BCrypt hash, revokes all sessions and invalidates outstanding tokens in one account-locked transaction. Reset does not verify email or log in.

Raw random tokens appear only in process memory and the intended SMTP message. Token validation stores SHA-256; delivery stores AES-256-GCM ciphertext bound to the token UUID. Queue payload contains only UUID. Ciphertext is erased on send/consumption/invalidation/expiry processing. Terminal failed jobs can retain encrypted delivery until an operational cleanup policy is added; tokens expire regardless. Production key rotation must drain or migrate pending ciphertext before replacing the shared key. Fixture keys in local/test configuration are public and must never be deployed.

Worker delivery uses account-first locking, bounded SMTP timeouts and deterministic Message-ID. Completed delivery is skipped on ordinary replay. SMTP acceptance followed by worker/database failure can still send a duplicate on retry: this is at-least-once delivery, not an exactly-once guarantee. SMTP failure leaves registration successful and delivery retryable. Email links use the trusted configured base URL and fragment tokens; a future UI must read fragments and POST token JSON, without putting tokens in query strings or telemetry.

SMTP integration uses Boot-managed JavaMailSender, based on [official Spring Boot documentation](https://docs.spring.io/spring-boot/reference/io/email.html). Local capture uses [Mailpit's API](https://mailpit.axllent.org/docs/api-v1/). No real provider account or externally addressed email was used. Production SMTP/TLS/credentials and Cloudflare deployment remain unverified.

## Execution record

- Existing host-owned linked worktree reused; new `feature/identity-email` from merged develop. Existing roadmap/inline/PR authorization retained; no new approval ceremony. Design builder check: nothing important left unanswered.
- Task 1 RED: missing email lifecycle/cipher/delivery types. GREEN: five real PostgreSQL lifecycle tests, including actual SMTP capture in an isolated Mailpit container, failure/recovery, completed replay, ciphertext erasure, atomic enqueue rollback, concurrent confirmation, expiry/purpose/reuse and reset revocation/old-password rejection. `IdentityEmailsTests`: BUILD SUCCESS, 5 tests, zero failures/errors (1m15s).
- Task 2 RED: forgot returned 401 instead of 202; confirmation returned 401 instead of 204 before new route adapters existed. Authoritative OpenAPI 1.2 was updated before controller implementation. HTTP GREEN/full suite and runtime checks are recorded after observation.
- Test table cleanup lists include new foreign-key tables. New SMTP dependency remains managed by Spring Boot. Admin-only startup must stay independent of email key configuration through lazy email workflow wiring.
- Avoid another whole local Docker stack while the 7.7 GB host is memory-starved. The previous slice's local full-stack timeout is not repeated or reclassified as a pass; isolated lifecycle SMTP and independent CI runtime provide separate evidence.
- Native verification document acts as durable execution ledger, avoiding the prior policy-blocked recursive cleanup of disposable scratch directories. Interface preflight: transaction-based issue -> public JobQueue; JSON UUID -> worker delivery; same account lock -> login/refresh/reset; HTTP routes -> shared CSRF/limits. No unresolved interface conflict.

## Independent review and regression evidence

One fresh read-only whole-change review found no Critical issue and two Important issues:

- Expiry after account-lock waits: PostgreSQL `CURRENT_TIMESTAMP` is fixed at transaction start. A deterministic test held the account lock, began token consumption, waited until database expiry, then released the lock. RED observed an expired token being accepted. The expiry predicate now uses `clock_timestamp()` after acquiring the lock. See [PostgreSQL time semantics](https://www.postgresql.org/docs/17/functions-datetime.html).
- Runtime smoke retry state: the initial query used `pending`; `JobStore.fail` returns retryable work to `queued`. A failing diagnostic identified the mismatch. The final query requires `queued` with a positive attempt count before SMTP recovery, so a merely claimed/processing first attempt cannot masquerade as a completed failed send. The actual worker outage/recovery flow remains the acceptance check on CI, not this text diagnostic.

All declined-to-judge items were ruled on explicitly: independent runtime/latest CI execution belongs to the executor; production SMTP authentication/TLS/provider/origin, key rotation/draining, terminal ciphertext cleanup, frontend fragment handling and proxy trust remain documented follow-up; load performance is unmeasured. Exactly-once delivery across SMTP acceptance/database failure is unavailable and its duplicate window is accepted rather than claimed solved. No second review is required/requested; the blocking-fix pass and green verification close this review.

## Observed checks

- First full `mvnw.cmd -B clean verify`: **69 tests, zero failures/errors/skips**, BUILD SUCCESS in 4m01s. Includes two new race/config tests beyond initial lifecycle/HTTP checks, all existing authentication/profile/job/architecture/runtime-isolation checks.
- Packaged `Test-IdentityAdmin.ps1`: PASS for real admin creation, duplicate refusal, unverified state, private input and environment restoration. Admin-only process remains independent of email-key initialization.
- OpenAPI 1.2 syntax lint, five saved email requests, Compose configuration and PowerShell parsing passed. No live provider, cloud publication or production delivery is claimed.
- Final reviewed backend verification (including the new lock-wait expiry regression), real proxy/worker outage flow and source/runtime-image scans are recorded by the final PR checks/artifacts. Existing full-stack local RAM limitation is respected; no full-stack local pass is claimed.
- Initial branch CI passed backend/frontend/runtime behavior but source and container gates failed on the public email encryption fixture. The exact public fixture and its decoded 32-byte form are now narrowly allowlisted in Gitleaks, without excluding configuration paths or key names. A real local source scan returned 0/no leaks; a synthetic random-key stdin control returned 1/detected as required. Runtime image dependency gates had no blocking finding in that initial run; latest whole-flow/PR gates remain mandatory.
- Postman CLI 1.75 reports `unknown command 'status'`; existing local OpenAPI/collections are reused without inventing a cloud workspace or claiming cloud reporting. Reports remain local/CI artifacts.
- Final reviewed `mvnw.cmd -B clean verify`: **70 tests, zero failures/errors/skips**, BUILD SUCCESS in 4m21s (2026-12-04). Eight lifecycle tests now include lock-wait expiry rejection, reset/login/refresh race, concurrent resends, configuration validation, actual isolated SMTP failure/recovery and durable secret handling; two HTTP tests cover generic acknowledgements, shared limits, CSRF, verification/reset and old bearer/password rejection. The required review fix pass is GREEN.

Remote correctness, source/runtime-image gates and final artifact summaries are attached to the feature PR. They are a separate gate from local backend/SMTP evidence; no production/load result is implied.
