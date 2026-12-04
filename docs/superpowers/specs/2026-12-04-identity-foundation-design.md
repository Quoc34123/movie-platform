# Identity accounts and profiles foundation

The supplied roadmap authorizes continuing Phase 03 after the merged Foundation work. This slice builds the owned Identity data and use cases before exposing authentication HTTP endpoints. The existing modular monolith, Java 21, PostgreSQL/Flyway and Spring Security remain in place.

## Outcome and boundaries

- An internal viewer-creation use case always creates an unverified VIEWER account and its first profile in one transaction. It accepts no role or verification flag.
- Viewer creation requires the first profile name as its third input. Admin provisioning also creates exactly one profile, named `Admin`; the same minimum/maximum rules apply to both roles.
- ADMIN accounts can only be provisioned through a dedicated, non-web command. An existing viewer can never be promoted by rerunning that command. Admin email remains unverified until the later verification flow.
- Other modules use the root `IdentityProfiles` facade and immutable `Profile` records, never Identity SQL/repositories. The facade accepts a trusted authenticated account UUID; the later HTTP adapter must derive that UUID from authentication, never request bodies.
- Profile list/create/rename/delete enforce ownership, minimum one and maximum three. Account-row locks serialize mutations across API processes; slot constraints independently enforce the maximum in PostgreSQL. Ten simultaneous creates from two profiles yield exactly one success. Concurrent deletes retain at least one.
- No controller, JWT, refresh/session cookie, email delivery, frontend or production administrator is created here. This is a prerequisite slice, not completed Phase 03. No new API contract is advertised.

## Builder decisions

These are implementation choices made by the implementer, not additional user requirements:

- Identity-owned tables: `identity_accounts`, `identity_profiles`, `identity_audit_log`. UUID keys, timestamps, normalized unique email, VIEWER/ADMIN role constraint, explicit verification state, profile slot 1..3 unique per account and cascading profile removal. Audit contains event/account/profile identifiers, never passwords or request payloads.
- Email: trim and lowercase with `Locale.ROOT`; ASCII mailbox/domain up to 254 characters validated with Bean Validation. No provider-specific dot/plus rewriting. Profile names are trimmed nonblank text up to 50 Unicode code points without control characters; names need not be unique.
- Passwords: Spring `DelegatingPasswordEncoder` with bcrypt strength 12, random salt and `{bcrypt}` prefix. Accept 12..72 UTF-8 bytes and at least 12 Unicode code points; reject NUL/unpaired surrogate input and oversized input instead of truncation. No password logging, CLI arguments or committed secrets. Work-factor performance is not claimed.
- Account insert uses `ON CONFLICT DO NOTHING RETURNING id`; duplicate email becomes a typed business error without changing the original hash/role/profile. Future registration HTTP must conceal this distinction from anonymous callers and add shared rate limits before exposure.
- Profile mutations take the account row lock first, then validate ownership/counts. Missing accounts and foreign/missing profiles return typed failures. JDBC uses parameters, transactions roll back failures and audit writes share the same transaction.
- A dedicated `IdentityAdminCommand` Java main starts a non-web Spring context, calls internal provisioning and closes it. Email is its sole argument; password comes only from `Console.readPassword()`, or `MOVIE_ADMIN_PASSWORD` for noninteractive use. Missing password/nonzero provisioning errors fail without echoing submitted values. The command rejects duplicate emails rather than promoting/replacing anything. Normal API/worker starts never run it. A small host PowerShell launcher invokes this dedicated main through the packaged Boot artifact using `PropertiesLauncher`; it never places passwords in process arguments and is checked against a real isolated database.

## Verification

Testcontainers PostgreSQL exercises normalization, salted BCrypt matching, forced VIEWER/unverified defaults, duplicate and concurrent duplicate creation, rollback after first-profile insert failure, audit secrecy and schema constraints. Profile tests exercise cross-owner CRUD denial, invalid names, maximum/minimum limits, ten concurrent creates and concurrent deletion. Dedicated CLI tests prove no web context/worker, successful provisioning, duplicate viewer refusal, missing/invalid credentials, sanitized failure and nonzero exit. All existing backend architecture/runtime/job tests and remote CI remain gates. Heavy local checks run sequentially on the 8 GB host.

Reference: [Spring Security password storage](https://docs.spring.io/spring-security/reference/features/authentication/password-storage.html). The branch retains the roadmap's remaining Phase 01 design gates and Phase 03 authentication/email/UI work.
