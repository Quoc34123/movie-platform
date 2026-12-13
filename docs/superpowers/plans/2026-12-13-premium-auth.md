# Premium authentication

Use React, TypeScript, React Router, CSS modules and the existing UI primitives. Preserve IdentityClient's in-memory access token, CSRF protection and refresh cookie. No backend changes or new dependencies.

1. Extract authentication pages from App.tsx into features/auth/AuthPages.tsx. Add AuthPages.module.css, authModel.ts and focused tests. Preserve generic email acknowledgements and fragment-only email tokens; scrub tokens immediately. Require explicit verification confirmation to prevent automatic consumption on mount.
2. Reuse the original optimized cinematic imagery in AuthLayout. Use centralized tokens, readable gradients, responsive split composition, visible focus and reduced motion support.
3. Implement shared validated forms, password visibility, confirmation, strength guidance, terms/privacy consent and duplicate submission protection. Match backend password policy (12 Unicode characters, maximum 72 UTF-8 bytes) and name policy (50 Unicode characters).
4. Add a safe internal destination helper and protected-route redirect. Preserve the destination through login/register links, reject external/protocol-relative/backslash/control-character destinations and auth loops. Never persist credentials or email tokens.
5. Run focused authentication and identity tests, regression tests, TypeScript, ESLint and production build serially. Verify desktop/mobile browser rendering and request an independent review. Record actual results below.

Unsupported: social providers and optional remember-me duration. The account name is the existing first profile name; agreement is required locally, not a backend consent audit record.

## Implementation and verification

All five implementation steps completed. Added features/auth pages, validation and redirect helpers; updated App auth routing, AuthLayout styling, library/player guards and relevant tests. Added a feature README and repeatable Edge browser check in frontend/tests/auth.mjs. No backend code or identity contract changes.

- Focused auth, identity, App, library and WatchPage suites: 47 tests passed across 7 files (`.artifacts/auth-tests-final.log`).
- After the final email-verification account-state refresh, reran auth/App: 17 tests passed (`.artifacts/auth-last-change.log`), including StrictMode token capture and password reset confirmation/session callback.
- Edge browser check passed against intercepted identity API responses: form validation, password visibility, registration, reset, explicit verification, protected destination and 1440/768/390px rendering. Screenshots visually inspected in `.artifacts/auth/`; no overflow or page errors. This does not prove email delivery.
- Reviewer found encoded/case-variant auth-destination bypass and invalid-field focus order; both fixed with regression tests.
- Final TypeScript, ESLint and Vite build all passed (exit 0), recorded in auth-types-final/auth-lint-final/auth-build-final logs. Existing lazy HLS bundle size advisory remains.
