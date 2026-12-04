# Identity email implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: `superpowers:executing-plans` inline, then one fresh whole-branch review.

**Goal:** Deliver queued verification and password recovery without exposing durable raw tokens.
**Architecture:** Identity owns token/delivery tables, encrypted delivery secrets and SMTP worker; public JobQueue participates in the caller transaction.
**Tech stack:** Existing Java 21, Spring Boot/JDBC/Redis/JOSE, Boot mail, JUnit/Testcontainers, Postman CLI.

Execute inline with `superpowers:executing-plans`, existing user roadmap authorization and one final fresh review. Spec: `../specs/2026-12-04-identity-email-design.md`. Reuse current host-owned worktree; base `0adf009`; preserve it after delivery.

1. Write PostgreSQL/SMTP lifecycle tests RED. Add Flyway V5, lazy internal email workflow/cipher/delivery worker, Boot mail dependency/settings. IdentityAccounts queues verification within createViewer transaction; password reset locks account and atomically revokes sessions. Test token expiry, hashing/encryption/transaction rollback, purpose/reuse/concurrency and SMTP failure/recovery; GREEN and commit.
2. Update authoritative OpenAPI first; add real HTTP RED tests and email controller/security/rate-limit routes; generic resend/forgot, confirm/reset, CSRF/no-store, clear cookies. Full backend GREEN plus packaged CLI isolation, then commit.
3. Extend saved requests and isolated runtime smoke with Mailpit capture and reset/verification flow. Lint, CI runtime/scans, README/roadmap/evidence. Fresh read-only review, one blocking-fix RED/GREEN pass, push feature branch and PR into develop. Wait latest push + PR CI and attach observed artifact counts; no merge.

Progress and rulings are recorded in `docs/architecture/identity-email-verification.md`. Avoid the previously policy-blocked recursive scratch cleanup; keep no new disposable ledger directory. SMTP duplicate window, key rotation, production provider/TLS and unmeasured performance stay explicit boundaries.

## Task details and checks

### Task 1

Files: `V5__create_identity_email.sql`, `identity/internal/IdentityEmails.java`, `EmailCipher.java`, `IdentityEmailDelivery.java`, `IdentityEmailJobHandler.java`; modify `IdentityAccounts.java`, POM and configuration. Test `IdentityEmailsTests.java`.
Interfaces: `IdentityEmails.issue(UUID,String)` (existing transaction); `request(String,String)` generic lookup; `confirm(String)`; `reset(String,String)`; `IdentityEmailDelivery.deliver(UUID)`; purposes `VERIFY` and `RESET`. Cipher `seal(UUID,String)`/`open(UUID,String)`.
- [x] Add tests and run `mvnw.cmd -B -Dtest=IdentityEmailsTests test`: expect missing types/behavior RED.
- [x] Implement account-first transactions and lazy admin-safe wiring. Test old-password/login and refresh/reset races, malformed/expired/purpose tokens, atomic queue rollback, encrypted/AAD storage, SMTP fail/recovery and completed replay. Run focused GREEN; commit.

### Task 2

Files: authoritative `static/api/v1/openapi.json`, `IdentityEmailController.java`, `AuthSecurityConfiguration.java`; `IdentityEmailApiTests.java`.
- [x] Specify routes/statuses before implementation; real CSRF HTTP RED must observe route denial/missing behavior.
- [x] Add controller and shared limits, generic acknowledgement and safe invalid-token errors. Run HTTP GREEN then `mvnw.cmd -B clean verify` and `Test-IdentityAdmin.ps1`; commit.

### Task 3

Files: `postman/collections/identity-email/`, existing `tests/resilience/Test-FoundationOperations.ps1`, CI lint, README/roadmap and verification record.
- [x] Save reproducible invalid/generic email requests; HTTP integration RED/GREEN covers the valid flow before the saved requests. Runtime smoke obtains valid token only from isolated Mailpit, never production mail; stdout/artifacts omit bodies/tokens. Lifecycle SMTP outage/retry passed; whole-worker proof is a final CI gate.
- [x] Lint, fresh whole-change review and one blocking-fix RED/GREEN pass. Local full verify:70 GREEN; CLI isolation passed; fixture-only Gitleaks exception verified with a positive control.
- Final delivery gate: push/create PR into develop, wait latest push/PR CI, inspect real worker/proxy/outage evidence and attach exact runs/results to PR before reporting completion. Preserve host-owned worktree; no merge.

Review focus: reset versus in-flight login/refresh; stale token versus resend; ciphertext swapping/key misconfiguration; SMTP acceptance/commit window; sender/base URL injection. Pin the first three in lifecycle tests, last two in SMTP/config tests; document the unavoidable duplicate window.
