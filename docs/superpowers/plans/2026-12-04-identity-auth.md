# Identity Authentication Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline, then one fresh whole-branch review.

**Goal:** Ship the backend authentication slice with durable revocation, safe cookies/CSRF, shared throttling and executable API evidence.
**Architecture:** Identity-owned PostgreSQL sessions/token hashes, Redis attempt counters, Spring JOSE bearer validation and cookie-backed CSRF through root technical extension contracts.
**Tech Stack:** Existing Java 21/Spring Boot/Security/JDBC/Redis plus Boot-managed OAuth2 resource-server starter, JUnit/Testcontainers, Postman CLI/PowerShell.
**Spec:** `docs/superpowers/specs/2026-12-04-identity-auth-design.md`.

## Constraints and review focus

- Exact routes/statuses/TTL/limits/cookie behavior in the spec govern all tasks. No email/UI/production provisioning.
- Never persist raw refresh tokens or expose module internals; never commit live credentials.
- Replay must commit revocation despite 401; account-lock ordering must prevent refresh/logout races.
- Validate live session on bearer use; no refresh cookie authentication or fallback user.
- Keep default security closed and private management isolated; run heavy local checks sequentially.

### Task 1: Durable session lifecycle

**Files:** `V4__create_identity_sessions.sql`, internal `AuthSessions`, `AuthFailure`, `SessionGrant`; `AuthSessionsTests`.
**Interfaces:** `login(email,password): SessionGrant`; `refresh(raw): SessionGrant`; `logout(raw): void`; `logoutAll(accountId): void`; `isActive(accountId,sessionId,role): boolean`. Grant carries account/session UUID, role, raw refresh and absolute expiry, stays internal.
- [x] Write/observe RED PostgreSQL tests for login/dummy rejection, hashed storage, rotation/replay, expiry, parallel refresh and logout-all revocation.
- [x] Implement new transactions with account locks, raw-token hashing and committed failure results; run lifecycle tests GREEN, commit.

### Task 2: HTTP contract and security adapters

**Files:** shared root security/error contracts, Identity internal JWT/settings/security policy/rate limiter/controller/filter, dependency/config, authoritative OpenAPI; `AuthApiTests` and limiter tests.
**Interfaces:** spec routes and DTOs; shared `HttpSecurityPolicy.configure(HttpSecurity)` and `ApiErrorWriter.write(request,response,status)`; Identity owns implementation.
- [x] Update authoritative OpenAPI before implementation. Write/observe RED integration tests for generic register, no escalation, login/rotation/me/logout-all, real CSRF, signature/expiry/claims, cache/cookie flags and throttling.
- [x] Implement maintained JOSE validation/live-session check, stateless CSRF cookies, safe error mapping and atomic Redis limits; preserve fallback/private management. Run focused + full backend GREEN; commit.

### Task 3: Reproducible proxy evidence and delivery

**Files:** saved auth collection, `Test-IdentityAuth.ps1`/existing operations smoke integration, CI, README/roadmap and verification record.
- [ ] Add saved Postman requests and observe the changed flow fail without auth capability, then run it against the real two-instance proxy. Check generic register, login/me, rotate, logout and denial; runtime credential values/reporting stay local.
- [ ] Run full backend verify, source/image/runtime gates, CLI isolation regression, contract/collection lint and real proxy requests; document actual limits.
- [ ] Fresh review, one blocking-fix pass with RED/GREEN, push new branch, create PR into develop and wait for both CI workflows. Preserve host-owned worktree.

Execution uses the existing user-approved roadmap and established inline/PR workflow. Record decisions and test evidence in `docs/architecture/identity-auth-verification.md`; no extra approval ceremony for routine reversible implementation choices.
