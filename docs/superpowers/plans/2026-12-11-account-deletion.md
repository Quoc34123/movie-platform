# Account Deletion Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan inline, task by task. One fresh final review; no implementation delegation.

**Goal:** Permanent local Viewer deletion with immediate revocation, durable sandbox cleanup and honest public privacy copy.

**Architecture:** Identity owns the atomic deletion and receipt/job. Synchronous root events clean dependent local data; an Identity-owned participant interface invokes Billing outside transactions. Billing retains fenced provider routing tombstones.

**Tech Stack:** Java 21, Spring/JDBC/PostgreSQL/Flyway, existing jobs, React/TypeScript/CSS Modules, OpenAPI/Postman CLI.

**Spec:** [Account deletion design](../specs/2026-12-11-account-deletion-design.md).

## Global constraints

- English UI and errors; sandbox payments only; no new dependencies.
- Module root contracts only; no cross-module SQL, no network calls in deletion transactions.
- No push, PR or merge in this slice.
- Developer instruction: do not add/run tests unless requested. No test code, assertions, simulations or API execution. Compilation/lint/read-only review only; runtime acceptance remains open.

## Review focus

1. Remote checkout running concurrently with deletion must remain recoverable and never restore access.
2. Password reset, login, refresh, profile/activity writes admitted before deletion must serialize or fail after account removal.
3. Stale webhook/worker retries must not resurrect premium or incorrectly complete ambiguous provider cleanup.
4. Failure before local commit rolls back everything; failure after commit retains pending durable cleanup.
5. Network errors and provider retention must not be presented as completed erasure in UI/privacy copy.

## Task 1: Contract and atomic Identity deletion

Files: OpenAPI; Identity root ActiveAccounts/AccountDeletionRequested/AccountDeletionParticipant; internal deletion service, controller integration, worker; Flyway V17 receipt.

Interfaces: `boolean ActiveAccounts.lockVerified(UUID)` requires an existing transaction; `AccountDeletionRequested(UUID)` event; `AccountDeletionParticipant.erase(UUID)` must complete idempotently or throw outside a transaction. `IdentityDeletion.request(UUID account, UUID session, String password, String confirmation)` atomically deletes, `complete(UUID)` invokes participants then completes receipt.

- [x] Define DELETE contract and unexecuted request examples without assertions.
- [x] Implement password comparison outside lock, hash/session recheck inside lock, Viewer restriction, profile events/account deletion/receipt/job, bounded reauthentication and cookies.
- [x] Implement worker completion with lazy participants, no cross-module implementation dependency.
- [x] Compile production backend with `./mvnw.cmd -B '-Dmaven.test.skip=true' package` (after Task 2 so event consumer is included).

## Task 2: Durable Billing closure

Files: Billing.java, StripeClient.java, new BillingAccountDeletion.java, Flyway V18, local Stripe dependency contract.

Interfaces: consume Task 1 root contracts; Billing synchronous listener marks deletion and clears URL; participant closes provider services outside DB transactions. Existing checkout keeps original stable attempt/expiry and records provider ID even if deletion races; deleted tombstones cannot project entitlement or start ordinary cancellations.

- [x] Add deletion/provider completion/reservation timestamp columns and conservative legacy backfill.
- [x] Lock verified Identity in checkout reservation; fence checkout response, membership and projection against deletion.
- [x] Recover ambiguous creation only inside 23 hours; validate checkout/subscription binding, expire open checkout, immediately cancel known/discovered subscriptions, confirm terminal state before completion.
- [x] Extend the local provider subset with documentation-only operations, marked unverified rather than simulated.
- [x] Compile production backend, inspect transaction boundaries and late-response conditions.

## Task 3: Settings, privacy and acceptance copy

Files: frontend/src/services/identity.ts, frontend/src/features/identity/AccountPrivacy.tsx, App.tsx/App.module.css.

- [x] Add deletion client without automatic retries and clear credentials on 202.
- [x] Explicit irreversible confirmation/password form for Viewer; disable pending controls, clear password after attempts, handle ambiguous network failure honestly.
- [x] Public Privacy route/footer and acceptance page with actual retention scope.
- [x] Run `npm.cmd run lint` and `npm.cmd run build` in frontend (no tests).

## Task 4: Evidence, review and local commit

- [x] Add structural collection lint to existing CI; do not add/run API tests.
- [x] Lint OpenAPI, Stripe dependency subset and saved requests; inspect diff/whitespace.
- [x] Write docs/architecture/account-deletion-verification.md; update roadmap implementation detail, keeping runtime acceptance open.
- [x] Fresh read-only whole-branch review against spec/plan; fix important findings, recompile/lint changed code, record limitations.
- [x] Commit locally and report branch/commit plus actual checks. No push/PR/merge.
