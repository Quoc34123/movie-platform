# Identity authentication verification

Scope: the backend register/login/session slice of Phase 03, based on merged PR #5 (`8f4e1c8`). This does not complete Phase 03 or establish production readiness. See the [design](../superpowers/specs/2026-12-04-identity-auth-design.md), [implementation plan](../superpowers/plans/2026-12-04-identity-auth.md) and [HTTP contract](../../backend/src/main/resources/static/api/v1/openapi.json).

## Behavior and boundaries

- Registration always creates an unverified Viewer and first profile in one transaction. Duplicate email returns the same 202 acknowledgement. Login rejects absent/wrong credentials with the same safe error; dummy BCrypt comparison covers absent accounts. Timing equalization/CAPTCHA remain bonus scope.
- HS256 tokens use maintained Spring Security JOSE, a configured key of at least 32 UTF-8 bytes, issuer/audience validation, UUID account/session claims, a maximum ten-minute lifetime and live PostgreSQL session/role validation. PostgreSQL failure denies bearer authentication. This extra database read is intentional for immediate revocation; no performance claim has been measured.
- Refresh values are random 256-bit tokens; only SHA-256 hashes are stored. Rotation retains consumed hashes until cleanup so replay revokes the family. Security mutations use independent transactions, account-first row locking and committed revocation before a 401. Concurrent use of one refresh can invalidate the winning response's session; this is deliberate reuse detection. Clients must serialize refresh calls.
- Sessions expire thirty days after login, without sliding extension. Logout revokes one family; logout-all revokes all account sessions. Expired/used records currently remain stored; a bounded retention/purge policy is future work.
- CSRF uses an HttpOnly SameSite=Strict cookie and masked token returned by GET `/api/v1/auth/csrf`. All auth POSTs require the matching header/cookie. Login clears CSRF; clients bootstrap again. No server HTTP session or refresh-cookie authentication is used. Production Secure cookies use `__Host-`, Path=/ and no Domain.
- Redis Lua counters share fixed sixty-second windows across APIs (IP 60; normalized email 5 across register/login). Hashed keys avoid raw emails in Redis key names. Redis failures return 503 for register/login/refresh, while PostgreSQL-backed logout remains usable. Connection/command timeouts are 500 ms, below the proxy timeout. These are attempt limits, not throughput benchmarks.
- Nginx replaces inbound forwarded addresses. Production Cloudflare address restoration and trusted network configuration still require deployment validation. Public example/test signing keys are fixtures only; production must supply a random private key and HTTPS/Secure cookies.
- Email verification/reset delivery, frontend screens, profile HTTP CRUD and verified/Premium playback checks remain future slices. Unverified login does not grant verification or Premium rights.

## Reproducible checks

Run heavy checks sequentially on the 8 GB development host:

```powershell
cd backend
.\mvnw.cmd -B clean verify
cd ..
.\tests\resilience\Test-IdentityAdmin.ps1
.\tests\resilience\Test-FoundationOperations.ps1
.\tests\security\Test-SecurityScans.ps1
postman spec lint backend/src/main/resources/static/api/v1/openapi.json --issueType=syntax --no-report-events
postman collection lint postman/collections/identity-auth -f warning
postman collection lint postman/collections/identity-auth-outage -f warning
docker compose --env-file .env.example config --quiet
```

The operations script owns a unique project, volumes and loopback ports; it does not stop the developer's stack. It runs saved requests through the real proxy/two APIs, including a deliberate outage of its own Redis and recovery. Runtime Postman credentials stay in memory; reporting is local and cloud publication is disabled. CI also scans the actual packaged runtime images and uploads evidence.

## Observations and implementation rulings

- Session tests first failed because the lifecycle implementation was absent, then five PostgreSQL tests passed. HTTP tests first observed GET CSRF returning 401 before the security adapter existed, then six HTTP integration tests passed, including real cookie/header CSRF, forged/expired/invalid claims, revocation, escalation denial and account/IP throttling.
- Two limiter instances share one real Redis in the concurrency test; ten attempts allow exactly five. A separate unavailable Redis test expects 503. Configuration tests reject missing/short keys and inspect Secure/HttpOnly/Strict/host cookie attributes.
- Full verification exposed API-profile signing settings overriding local/test fixtures. Moving the required default to base configuration preserves production failure on a missing key and allows explicit test/local overrides. Worker/admin remain non-web and do not instantiate JWT adapters.
- Spring Security's test CSRF postprocessor changes the repository used by the filter. Authentication tests instead bootstrap actual CSRF cookies and masked headers. Mock servlet header rendering omits generic SameSite cookie attributes, so the configuration test inspects the actual ServletCookie attribute; the saved network request separately asserts the real Set-Cookie header.
- The existing operations script is extended instead of adding a second stack owner. The authoritative local OpenAPI and saved collections are reused; no cloud workspace, sign-in or publication is required. Postman CLI 1.75 does not implement a `status` command, and cloud-only reporting/governance checks are not claimed.
- The host-owned worktree is preserved. Execution uses the existing roadmap authorization, with a native ignored progress ledger because the shell-specific ledger helper produced no usable record.

## Independent review

One fresh read-only reviewer examined the whole change against the design and plan. No Critical issue was found. The Important finding was Spring resource-server defaults excluding bearer requests from CSRF, contrary to this contract. A regression test requires bearer-only logout-all to return 403 without revoking the session. The Minor finding was that the original outage logout request had no live refresh cookie; the operations script now retains a separate live session in memory and verifies its bearer is denied after logout during the outage.

All declined-to-judge items were explicitly accepted as boundaries: email/reset/frontend/profile HTTP CRUD are next slices; playback entitlement has no endpoint here; production TLS/secrets/key rotation/Cloudflare trust belong to deployment; retention cleanup remains documented future work; load capacity and timing equalization/CAPTCHA are unmeasured/deferred. The reviewer did not independently rerun heavy verification on this 8 GB host; the executor and CI own that evidence. No second review was requested.

The saved Postman flow was added after HTTP integration RED/GREEN rather than rerun against a historical pre-auth stack. Its acceptance evidence is the real two-instance runtime run; no separate saved-collection RED result is claimed.

## Observed local results (2026-12-04)

- `backend/mvnw.cmd -B clean verify`: **60 tests, zero failures/errors/skips**, BUILD SUCCESS (4m25s). Includes architecture, existing account/profile concurrency, API/worker separation, job queue and new authentication checks.
- Bearer CSRF regression: first failed with expected 403 / actual 204; after overriding the resource-server exclusion, all seven authentication HTTP tests passed in full verification. The filter uses Spring's default unsafe-method matcher through its supported object postprocessor; no CSRF exemption is retained for bearer requests.
- Packaged `Test-IdentityAdmin.ps1`: PASS for creation, duplicate refusal, unverified state, secure input and environment restoration. Non-web admin startup remains isolated from servlet JWT configuration.
- OpenAPI syntax, foundation/auth/outage collection lint and Compose configuration passed. Authentication collections contain nine normal-flow requests and three outage requests; no cloud governance/reporting result is claimed.

- Full local Docker smoke was attempted on the 7.7 GB host with only about 3 MB physical RAM free. Foundation requests passed, but registration hit the 15-second proxy deadline (504) and login/refresh returned 503; the owned stack was cleaned up. This is a failed local run, not passing evidence. No timeout or security checks were relaxed. Cold-start health database calls also took over twelve seconds under this pressure; this host state is not a representative performance environment.
- The same committed operations script passed on the independent GitHub push runner in [run 47307154815](https://github.com/Quoc34123/movie-platform/actions/runs/47307154815): proxy DNS, legal fixture checks, normal auth requests, deliberate Redis outage, live-session logout revocation, Redis recovery, private routes, both monitoring targets and sample dispatch. Runtime image scanning was still running when this record was written; final job/artifact evidence is attached to PR #6.

Final push and PR CI links/results are maintained in [PR #6](https://github.com/Quoc34123/movie-platform/pull/6), including the documentation-only evidence update. A passed remote run does not make the failed local run pass or establish load capacity.
