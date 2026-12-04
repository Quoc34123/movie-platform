# Identity foundation verification — 2026-12-04

Scope: `feature/identity-foundation`, based on merged PR #4 (`a1c94bd`). This is the data/use-case prerequisite for Phase 03, not completed authentication. No Identity HTTP endpoints, JWT, cookies, email delivery or frontend are introduced.

## Data and transaction rules

Identity owns `identity_accounts`, `identity_profiles` and `identity_audit_log`. Emails are normalized with locale-independent lowercase and unique in PostgreSQL. Viewer creation accepts no role or verification flag and creates one profile and a safe audit event in the same transaction. Password hashing precedes the write transaction and uses salted BCrypt strength 12 with a versioned `{bcrypt}` prefix. Inputs beyond 72 UTF-8 bytes, fewer than 12 code points, NUL and unpaired surrogates are rejected instead of truncated.

The root `IdentityProfiles` contract accepts a trusted account UUID. The future HTTP adapter must derive this UUID from verified authentication. Account locks serialize reads/mutations; unique `(account_id, slot)` and slot range 1..3 enforce the maximum even if a writer bypasses the facade. Minimum one and ownership are service rules; other modules must not write these tables directly. Lists are bounded to three profiles and ordered by slot. Profile deletion currently has no Activity data to clean; the later Activity module must integrate deletion through public contracts.

Admin creation is an internal use case reached by the dedicated operator entrypoint. It inserts an unverified ADMIN and one `Admin` profile, refuses an existing email and never promotes a viewer. The launcher uses hidden input and a temporary child environment; no password argument or account secrets enter audit/log output. Its explicit admin profile has local database defaults and must not be mistaken for production provisioning.

## Verification record

- Baseline merged-develop workflow [47291941344](https://github.com/Quoc34123/movie-platform/actions/runs/47291941344): passed.
- Task 1 RED: missing account/password/rule types; GREEN: **6 real PostgreSQL tests**, no failures/errors. These cover first-profile rollback, normalization/defaults, salt/matching, invalid Unicode/byte lengths, duplicate credential preservation, competing registrations and database role/slot constraints.
- Task 2 RED: missing profile facade/projection; GREEN: **13 account/profile tests**, no failures/errors. Ten concurrent creates from two profiles yield exactly one success; concurrent deletion preserves one profile. Ownership, names, safe audit, own CRUD and cascading account-owned rows are exercised.
- Task 3 RED: missing command capability; GREEN: **4 command tests**, including real Java subprocesses and a real non-web context. A subprocess regression exposed DevTools relaunching the one-shot main with Spring arguments; the explicit main now disables restart before bootstrap. Packaged smoke initially rejected the old JAR without this main, then caught inherited child stdout bypassing PowerShell pipelines; the launcher now drains both streams concurrently and forwards their output.
- Full local `mvnw.cmd -B clean verify`: **42 tests**, zero failures/errors/skips, packaged successfully in 2m44s. CLI smoke and remote results remain separate gates; no passing outcome is implied merely by configured checks.
- Packaged `Test-IdentityAdmin.ps1`: **passed**, exit zero, with a fresh owned PostgreSQL container. Both first creation and duplicate refusal ran through the real PowerShell launcher and packaged main. The report confirmed unverified state, one profile, restored parent environment and no password in captured output; cleanup left no owned container. Source Gitleaks and frontend dependency gates also passed. Reports describe successful runs; always check the current test exit code.

The [branch Actions page](https://github.com/Quoc34123/movie-platform/actions?query=branch%3Afeature%2Fidentity-foundation) records remote Linux outcomes separately from these local PowerShell 5 results. The unchanged frontend and complete runtime-image/stack checks run again there. No fresh local frontend build or complete Compose stack smoke is claimed for this slice.

## Reproduce

With Java 21 and Docker available:

```powershell
cd backend
.\mvnw.cmd -B clean verify
cd ..
.\tests\resilience\Test-IdentityAdmin.ps1
```

The packaged smoke owns a uniquely named PostgreSQL container and removes only that container and its anonymous volume. It replaces interactive password input only; the PowerShell launcher, packaged Java process, migrations and database are real. Run heavy checks sequentially on the 8 GB development host. CI runs the same packaged smoke after backend verification and retains its sanitized report for seven days.

## Decisions and limits

- A bounded Identity data slice precedes network authentication. Anonymous registration must later conceal duplicate-email distinctions and add shared rate limits before exposure; existing HTTP security remains closed.
- Admin and viewer accounts both start with a profile; viewer naming is a required input and the admin default is `Admin`. These resolve the fresh builder's two questions.
- Profile reads briefly lock the account as well, trading per-account read concurrency for a consistent tiny result; no performance numbers are claimed.
- Focused components reuse existing validation/transaction beans; a separate configuration class would add no behavior.
- Native PowerShell records the ignored execution ledger because the installed Bash helpers returned no artifacts in earlier work. Helper automation is not exercised.
- Full Phase 01 review and Phase 03 auth/email/UI acceptance remain open in the roadmap.

## Fresh branch review and rulings

Review of `a1c94bd..39f3437` found one Important issue and no Critical/Minor findings: overriding active profiles did not suppress inherited includes/profile groups, allowing worker activation in the command. Both regression tests failed before the fix. The dedicated application now checks resolved profiles in a context initializer and refuses anything except `admin` before bean registration. This intentionally rejects even harmless extra profiles; operators configure the database through environment variables. Full-suite and packaged verification must pass again after this change.

Post-fix `mvnw.cmd -B clean verify`: **44 tests**, zero failures/errors/skips, package successful in 2m47s. Both include/group regression tests pass, alongside all existing architecture, account/profile, subprocess, job/worker and API infrastructure checks.

The rebuilt package then passed the real launcher/PostgreSQL smoke again; no owned test container remained. Final source secret/dependency scans, explicit `.env.example` Compose validation and diff checks passed. Remote checks are linked from the branch/PR rather than inferred from these local results.

Reviewer scope rulings: HTTP auth/session/email/browser behavior and anonymous duplicate concealment remain later work, so internal failures are not claimed as public-safe registration responses. Production permissions/configuration and BCrypt/lock load measurements remain unverified. Minimum one profile is intentionally enforced by the facade, while the database caps the maximum. Activity deletion integration and retention beyond current account-owned rows are deferred until those workflows exist. Local suites/scans and remote gates supply execution evidence separately from the read-only review. Interactive prompting beyond the tested hidden-input adapter and arbitrary hostile JVM agents/triggers/bootstrap overrides are not claimed as covered; this is a local operator command, not a sandbox against its operator.
