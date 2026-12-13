# Account management

Preserve React Router, CSS modules, UI primitives and IdentityClient. Implement an account area at /account/:section; retain /settings as the profile landing page and /profiles as the existing multi-profile manager.

## Files and tasks

1. `features/account/AccountPage.tsx`, `AccountLayout.tsx`, `Account.module.css`: protected responsive sidebar/mobile navigation; profile identity summary, active sections and reusable section/card/status patterns. Profile edits use the owned profile rename API. Email and initials avatar are read-only because the account has no email or avatar update endpoint.
2. `useUnsavedChanges.tsx`: warn before leaving dirty profile, password or preference forms through links, mobile navigation, browser history and reload; accessible discard confirmation. Preserve the draft when staying.
3. `AccountProfile.tsx`, `AccountSecurity.tsx`: validation, save/error feedback, email verification status, actual password change with current-password confirmation; explicit confirmation for logout/current/all devices. Session listing and other-device-only revocation are unsupported; label these limits accurately.
4. Minimum identity extension: POST /api/v1/auth/password/change, bearer + CSRF + rate limit, current/new password input, 204 success. Validate password before updating, lock/recheck the account and active session, revoke all sessions and pending email recovery/verification material atomically, clear cookies and require login afterward. Never replay ambiguous password writes automatically. Add backend tests, OpenAPI and runnable Postman requests before implementation.
5. `AccountSubscription.tsx`: real subscription status/period, verified-account checkout through existing hosted URL validator, cancellation confirmation and provider-pending states. No invented billing transactions or invoices: Billing section explains missing history/invoice APIs.
6. `playbackPreferences.ts`, `AccountPreferences.tsx`: browser-local playback defaults, scoped by account UUID and explicitly not synchronized. Apply speed, muted start, automatic playback (subject to browser policy), audio/subtitle language to actual supplied media tracks. English-only UI language is stated clearly; do not pretend translations exist.
7. Notifications: describe mandatory account emails and unavailable optional notification preferences; no fake switches. Privacy: watch history links, clear this browser's defaults, existing password-confirmed account deletion; no invented data exports.
8. Test meaningful form/guard/mutation scenarios, backend credential/session guarantees and media preference selection. Run tests, TypeScript, lint, build serially due memory constraints; check desktop/mobile in Edge and obtain static review. Rebuild/deploy changed API and web assets after verification so the new UI works on the local stack.

## API contract

POST `/api/v1/auth/password/change`

Body: `{ currentPassword: string, newPassword: string }`, each at most 72 UTF-16 code units; new password at least 12 Unicode characters, at most 72 UTF-8 bytes, valid Unicode, no NUL, different from current password. Authenticated active bearer session and CSRF cookie/header required. Rate limited by account and IP, no-store responses.

204: credentials changed, all sessions revoked, refresh/CSRF cookies cleared; frontend drops in-memory identity and sends the user to login with a success receipt. 400: invalid new password, incorrect current password or stale credential comparison. 401: missing/expired/revoked session. 403: missing/invalid CSRF. 429: throttled. 503: transient service failure. No automatic retry; a lost response may have succeeded.

## Completed implementation and evidence

- All seven account sections implemented, with the backend capability boundaries described above and in the feature README.
- Shared profile/password validation, dirty-form guards and accessible confirmation dialogs. API mutations do not replay automatically when ambiguous. Expired account sessions clear stale UI identity and preserve the next login destination.
- Review findings addressed: stale profile/status responses, subscription read/cancel ordering and unmounted checkout/cancellation side effects. Added regression tests for delayed rename, verification-state merge, serialization and leaving during pricing.
- Browser history investigation proved later capture listeners on Window do not precede earlier target listeners. Added the eagerly registered HMR-safe history dispatcher; real browser tests verify Back/Forward cancel/discard and reload warnings. Global search submission/selection uses the shared guarded-navigation event so keyboard search cannot silently discard drafts; nested dialog cancel/focus/body scroll restoration verified.
- New password endpoint documented in OpenAPI 1.17.0 and saved Postman requests. No schema migration or external identity provider change.
- Backend red test first failed with missing endpoint (404); final `PasswordChangeApiTests` passed 10 tests against PostgreSQL/Redis Testcontainers, including inherited auth coverage. Host package succeeded; both local API instances updated and healthy.
- Frontend broad regression: 57 tests passed across 12 files. After final fixes, targeted account/auth/identity/App rerun: 38 tests passed across 6 files. Logs: `.artifacts/account-tests-final.log`, `account-last-tests.log`.
- Edge account suite passed at 1440/768/390px with intercepted APIs. Covers profile validation/save rollback, ownership, link/profile/Back/Forward/reload dirty guards, stored defaults, cancellation confirmation/provider pending, privacy reset and password-change receipt. Screenshots in `.artifacts/account/` inspected for desktop/mobile.
- Actual HLS browser suite passed after fixing early track preference selection: defaults apply once metadata is ready, before user overrides. Verified persisted speed, muted autoplay, supplied English subtitles and manual override, plus existing playback controls/resume/checkpoints. Log: `.artifacts/account-player-browser.log`.
- Real local Postman collection: 12 requests, 18 assertions, zero failures; verifies old/current/new credential and session behavior. Early runs during new-instance initialization returned 503; a subsequent full run passed after both instances warmed. No throttling or security protections were disabled. Log: `.artifacts/account-postman-final.log`.
- Postman local schema lint: 12 requests, no errors or warnings. No remote workspace publication or organization-wide consumer discovery; the unauthenticated CLI works locally. No user credentials exported.
- After the final global-search guard and subscription lifecycle fixes: 35 tests passed across 7 relevant suites (`account-final-regression.log`). Final TypeScript, ESLint with zero warnings and production build all passed, exit 0. Existing lazy HLS bundle-size advisory remains. Logs: `account-types-final.log`, `account-lint-final.log`, `account-build-final.log`.
- Built and deployed the verified web assets into the local web container. Web and both API instances healthy; `/account/profile` returns the production SPA at port 8080. Repeated the full account browser suite against that production build with intercepted identity responses; passed (`account-production-browser.log`). API behavior separately verified against the real local backend as above.
