# Identity Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Establish transactional Identity account/profile rules and safe CLI-only admin provisioning before authentication adapters.

**Architecture:** Identity owns JDBC persistence and Flyway tables; only the root profile facade is shared. PostgreSQL account row locks serialize mutations; unique profile slots bound cardinality. A separate non-web Java main provisions admins without modifying API or worker behavior.

**Tech Stack:** Java 21, existing Spring Boot/Security/JDBC, PostgreSQL 17, Flyway, JUnit/Testcontainers, PowerShell.

**Spec:** `docs/superpowers/specs/2026-12-04-identity-foundation-design.md`.

## Global constraints

- No HTTP auth/profile endpoints, secrets in Git/logs/process arguments, production changes or new dependencies.
- Viewer accounts start VIEWER and unverified, with one profile in the same transaction. Existing viewers cannot become admins through provisioning.
- BCrypt strength 12, `{bcrypt}` prefix, 12..72 UTF-8 bytes and at least 12 code points; reject NUL/unpaired surrogates.
- Normalize ASCII emails by trim/lowercase, maximum 254; profile names trim/nonblank, maximum 50 code points, no control characters.
- Profiles belong to one account; minimum one/maximum three, UUID references and module-root contracts only.

## Review focus

- Duplicate/concurrent email creation must not replace credentials or elevate a viewer (Task 1/3 tests).
- Account creation must roll back if its first profile or audit cannot be written (Task 1 test).
- Foreign profile identifiers must never disclose or mutate another account's data (Task 2 tests).
- Concurrent create/delete must preserve cardinality across separate transactions (Task 2 tests).
- Invalid CLI inputs must fail without starting HTTP/worker or exposing password/email in diagnostics (Task 3 tests).

### Task 1: Account persistence and password policy

**Files:** create migration `V3__create_identity.sql`; under `identity/internal/` create `IdentityAccounts`, `IdentityPasswords`, `IdentityInput`, `IdentityConfiguration`; root `IdentityRuleViolation`. Test `identity/internal/IdentityAccountsTests.java`.

**Interfaces:** `IdentityAccounts.createViewer(String email, String password, String name): UUID`; package-private `createAdmin(String email, String password): UUID`. `IdentityPasswords.encode(String): String`, `matches(String,String): boolean`. Typed `IdentityRuleViolation.Reason` for INVALID_INPUT, DUPLICATE_EMAIL, ACCOUNT_NOT_FOUND, PROFILE_NOT_FOUND, PROFILE_LIMIT, LAST_PROFILE.

- [x] Write PostgreSQL tests for normalized unique account + first profile + audit, BCrypt matching/salt and defaults, invalid byte/Unicode/email inputs, duplicate preservation, simultaneous duplicate creates, DB role/slot constraints and forced profile-insert failure rollback.
- [x] Run `./mvnw.cmd -B -Dtest=IdentityAccountsTests test`; expected RED: missing Identity capability.
- [x] Implement migration and transactional parameterized JDBC creation with conditional insert; encode before opening the write transaction. Internal admin creation shares validated persistence but is not a root facade.
- [x] Run focused tests; expected GREEN. Commit account foundation.

### Task 2: Owned profile facade and concurrency

**Files:** root `IdentityProfiles.java`, `Profile.java`; internal `JdbcIdentityProfiles.java`; test `IdentityProfilesTests.java`.

**Interfaces:** root facade `list(UUID accountId): List<Profile>`, `create(UUID accountId,String name): Profile`, `rename(UUID accountId,UUID profileId,String name): Profile`, `delete(UUID accountId,UUID profileId): void`; immutable `Profile(UUID id,String name)`. Consume Task 1 account tables, input validation and typed failures.

- [x] Write PostgreSQL tests for own CRUD, foreign IDs and missing account/profile denial, Unicode names/bounds, last-profile refusal, ten concurrent creates from two profiles (one success), and concurrent deletes retaining one.
- [x] Run `./mvnw.cmd -B -Dtest=IdentityProfilesTests test`; expected RED.
- [x] Implement account locking, owned SQL, available slots and transactional audit. No internal types in root return values.
- [x] Run profile and account suites; expected GREEN. Commit profile facade.

### Task 3: CLI provisioning and acceptance record

**Files:** internal `IdentityAdminCommand.java`; launcher `scripts/New-LocalAdmin.ps1`; tests `IdentityAdminCommandTests.java`; README, roadmap and `docs/architecture/identity-foundation-verification.md`.

**Interfaces:** dedicated main `IdentityAdminCommand.main(String[])` with exactly one email argument; password from console or environment. Launch via `java -Dloader.main=... -cp backend/target/backend-0.0.1-SNAPSHOT.jar org.springframework.boot.loader.launch.PropertiesLauncher <email>`, non-web context profile `admin` plus configured environment. Exit zero on created admin, nonzero with sanitized errors otherwise; no auto-promotion. Launcher prompts secure input, temporarily passes password via child-process environment, restores parent environment in finally, and returns child's exit status.

- [x] Write real-context tests for dedicated provisioning path (ADMIN/unverified/one profile), duplicate viewer refusal, invalid inputs and no web/worker beans. Add subprocess smoke against isolated PostgreSQL for exit status and sanitized diagnostics; launcher must not leak password in arguments/output.
- [x] Run new tests before CLI implementation; expected RED.
- [x] Implement dedicated main/launcher and focused docs; never register a provisioning runner on ordinary API/worker startup.
- [x] Run `./mvnw.cmd -B clean verify` sequentially, build then execute real CLI smoke, source scans, Compose validation and diff checks. Expected all GREEN; record actual evidence and any unverified boundaries.
- [x] Fresh whole-branch review, handle blocking findings, push `feature/identity-foundation` and wait for all remote CI jobs. Preserve host-owned worktree.

## Execution record

Based on merged PR #4, `a1c94bd`. User's roadmap and repeated instructions to continue authorize inline implementation and routine decisions without a new permission ceremony. This remains a prerequisite slice of Phase 03. Record meaningful rulings and test evidence in the final verification document.
