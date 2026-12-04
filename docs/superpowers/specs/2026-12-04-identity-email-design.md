# Identity email verification and password recovery

Continue the approved Phase 03 roadmap from merged PR #6 (`0adf009`), on `feature/identity-email`. Implement backend queued email verification/resend and forgot/reset password. No frontend/profile CRUD, external provider provisioning or real email delivery is authorized here; use local SMTP/Mailpit and isolated test services. Existing host-owned worktree is reused.

## Contract and security

- Successful new Viewer registration atomically creates account, first profile, verification token and durable email job. Duplicate registration retains its generic 202 response and sends no new message. SMTP is never called from API requests.
- `POST /api/v1/auth/verification/resend` and `/password/forgot`: `{email}`, always generic 202 for syntactically valid absent/existing/ineligible accounts. Resend issues only for unverified accounts; forgot issues for existing accounts. Both share existing five-per-email and sixty-per-IP windows with register/login. Redis unavailable =>503. Input errors=>400. No account existence returned.
- `POST /api/v1/auth/verification/confirm`: `{token}` =>204, invalid/expired/consumed/wrong-purpose=>400. Verify only the token's account; no token value in response.
- `POST /api/v1/auth/password/reset`: `{token,password}` =>204, invalid/expired/consumed/wrong-purpose=>400. Enforce existing password policy, update hash, revoke all access/refresh sessions and invalidate all outstanding email tokens atomically. Does not mark email verified or log in automatically. Clear local auth cookies on success.
- All routes are public but require real CSRF cookie/masked header. Confirm/reset also use the shared IP limit. Tokens are submitted in JSON bodies, never query strings. All responses no-store and safe English errors.
- Verification expires after 24 hours; reset after 30 minutes. Random 256-bit base64url values, SHA-256 hashes stored. Resend/forgot invalidates prior outstanding token of the same purpose under account-first locks; concurrent consumption succeeds once. Reset coordinates with existing login/refresh via the same account row lock and password-hash recheck.

## Durable delivery

Identity owns `identity_email_tokens` and `identity_email_deliveries`. Jobs use public `JobQueue` in the business transaction; payload contains only token UUID, never email/password/raw token. A separate required 32-byte base64 AES-GCM key encrypts the delivery token, with token UUID as authenticated context. Public local/test key fixtures are explicit; production API/worker require a private key shared between processes. Admin-only startup must not require it. Rotating this key needs a drain/migration procedure, deferred to deployment.

Identity worker JobHandler locks account then token/delivery; skips completed/used/expired entries, clears ciphertext, otherwise sends a plain-text SMTP message with a configured sender and fixed trusted public base URL. Verification/reset links carry token in the URL fragment (`/verify#token=...`, `/reset#token=...`), ready for future UI, never a Host-header-derived origin. Persist completion and erase ciphertext after SMTP acceptance. Bounded SMTP connect/read/write timeouts prevent indefinite blocking. Retry uses existing bounded job/lease machinery. Deterministic Message-ID and completed-row check suppress normal replay; SMTP acceptance followed by a process/database failure can still duplicate delivery (at-least-once, no exactly-once claim). SMTP failure rolls back delivery completion but account registration remains committed.

New key/base-url and SMTP configuration are the implementer's calls, based on existing Mailpit/worker architecture. Use Boot-managed JavaMailSender, not handwritten SMTP. Production TLS/auth configuration remains explicit deployment work. Source: https://docs.spring.io/spring-boot/reference/io/email.html (verified 2026-12-04).

## Acceptance

Real PostgreSQL/Redis tests prove atomic queueing, no raw secrets in durable storage, expiry/purpose/reuse, concurrent consumption/resend, reset revocation and old-password rejection, generic responses/CSRF/limits. Real isolated SMTP capture proves first delivery/replay suppression, failure leaves a retryable delivery, recovery sends the same valid token, expired entries are not sent. Full backend, CLI isolation, architecture, lint/contract and source/runtime-image CI gates remain required. Saved requests plus an isolated proxy/Mailpit smoke exercise register -> verification -> forgot -> reset -> old JWT/password denied -> new login. Do not run another full local stack while host RAM is exhausted; CI may provide the independent runtime evidence, with that limitation documented. One fresh whole-change review before PR delivery; no merge.
