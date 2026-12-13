# Identity, account and billing integration audit — 2026-12-13

Scope: frontend auth/account/customer checkout and administrator billing, shared identity transport, backend controllers/security and backend/src/main/resources/static/api/v1/openapi.json. Static source/contract inspection only; no live requests, payment operations, browser runs or heavy tests performed by this audit worker. Existing dirty files preserved.

## Findings

### P1 — Expired bearer prevents refresh and public account recovery (corrected; verification pending)

Evidence: frontend/src/services/identity.ts previously attached Authorization unconditionally in request (original line 89), including the refresh POST at original line 119. A protected 401 invokes refresh (original lines 98–102). AuthSecurityConfiguration.java:59–63 declares public auth routes permitAll while enabling bearer authentication. AuthTokens.java:29 validates expiration with zero clock skew; access JWT lifetime is ten minutes (:38–39). An expired bearer therefore fails the security filter before the cookie refresh controller, and refresh clears client identity on failure. Forgot-password, verification resend/confirmation, reset and cookie logout suffered the same stale-bearer rejection.

Correction: explicit public-auth allowlist omits bearer for the eight cookie/credential/email-token endpoints. Protected auth/me, password/change, account deletion and logout-all retain bearer. identity.test.ts now models bearer rejection during concurrent refresh and parameterizes all eight public endpoints with an existing access token. Parent coordinates execution; these new tests were not run by this worker.

### P2 — Cached CSRF cannot recover after another tab rotates the cookie (static; live-unverified)

Evidence: frontend/src/services/identity.ts:62–72 caches the masked CSRF indefinitely; login invalidates only this client instance’s cache. AuthController.java login calls cookies.clearCsrf; logout/password change/deletion also clear cookies. Browser cookies are shared across tabs, while each IdentityClient cache is independent. A login/logout in a second tab can leave this tab sending an old header with a different/missing cookie, yielding 403 for checkout, cancellation, profile changes or account actions. The request transport only handles 401 refresh, not stale-CSRF recovery. Some screens advise reloading, but this remains an interruption across otherwise valid sessions.

Recommendation: invalidate/reacquire CSRF across tabs on auth transitions, or fetch a fresh masked CSRF before unsafe requests; avoid automatically replaying destructive or ambiguous operations. Add a two-client shared-cookie regression. No patch made for this finding.

## Action inventory and contract mapping

| Surface | Action groups and API integration |
| --- | --- |
| Login/register | Email/password, password visibility, initial viewing name, password confirmation, terms checkbox; POST auth/login/register, then auth/me after login. Registration uses generic anti-enumeration receipt. |
| Recovery/verification | Request reset/resend link, explicit verification confirmation, token-based password reset; auth/password/forgot, verification/resend, verification/confirm, password/reset. Fragment tokens removed from URL after capture. |
| Account profile | Select viewing profile with dirty-change guard; save/reset profile name (PATCH profiles/{id}); read-only email; resend verification; refresh auth/me; manage profiles link. |
| Account security | Current/new/confirm password form (POST auth/password/change); show/hide password; current/all-session logout confirmation (POST auth/logout/logout-all). Password-change success revokes all sessions and redirects to sign-in. |
| Account subscription | GET billing/subscription; upgrade through plan availability check and /checkout; cancellation confirmation POST billing/subscription/cancel; manual refresh. Cancellation stays pending until synchronized confirmation. |
| Account preferences/privacy | Browser-only playback defaults save/reset; clear preference confirmation; watch-history/watchlist links; viewer deletion with current password and exact DELETE text via DELETE auth/account; admin deletion visibly operator managed. |
| Pricing/checkout | Free and configured monthly Premium catalog; auth/verification/availability checks; order review and terms checkbox; subscription and plan revalidation; POST billing/checkout; validate Stripe test hosted URL before navigation. No raw card input. |
| Payment return | /payment and /payment/:result GET billing/checkout/status; manual refresh and bounded polling; server-owned latest checkout establishes outcome, URL does not. Subscription access separately confirmed. |
| Admin subscriptions | GET admin/billing/plans/subscriptions; reference/account search, status filter, cursor navigation, refresh, detail drawer GET subscriptions/{accountId}; user-directory links. Plan editing and subscription mutations unavailable. |
| Admin transactions | GET admin/billing/checkouts; search, date range apply/reset, cursor navigation, detail drawer; explicit reservation-only labels. Refunds, export, payment-method/status/amount fields unavailable rather than fabricated. |
| Admin analytics | GET admin/billing/analytics; date filters, refresh, registration daily table/chart, current subscription counts; unsupported revenue/watch/retention charts visibly unavailable. |

## Confirmed static alignment and constraints

- Enumerated auth, profile, customer billing and admin billing service paths/methods exist in OpenAPI and corresponding controllers. Interfaces match controller record fields, nullable billing amounts, subscription state flags and UUID cursor shapes.
- Universal unsafe-request CSRF protection applies to bearer requests; only exact Stripe webhook POST uses a separate exempt chain. Cookie credentials are same-origin and bearer tokens remain private in-memory fields.
- Backend CatalogSecurity.java:19 restricts /api/v1/admin/** to ADMIN. UI gating is not the sole authorization control.
- Profile names are validated at 1–50 code points; new passwords at 12+ code points and at most 72 UTF-8 bytes; frontend/backend share these meaningful constraints. Backend remains authoritative. Email UI deliberately restricts to ASCII and 254 characters, matching normalized backend constraints.
- Account deletion and password change disable automatic refresh/replay to avoid repeating destructive/credential operations after ambiguous outcomes. Provider cleanup is separately disclosed; browser preference cleanup does not block deletion success.
- Stripe return URLs point to /payment/pending and /payment/cancelled. Checkout URL allowlist requires https://checkout.stripe.com and test-session payment path; backend uses fixed configured monthly plan and owned account, not client plan/payment identifiers.
- Pricing, checkout, account and admin billing display sandbox limits. Missing invoices, refunds, plan administration, payment ledgers, notification preference APIs and synced preferences are disclosed.
- Privacy notice describes local deletion, delayed Stripe cleanup, retained minimal references/logs/backups, and absence of automated retention controls. No secret/environment values inspected or printed.

## Remaining live verification

Parent should run identity transport regressions and existing frontend checks; then verify expired JWT with a valid refresh cookie against real Spring security, two-tab CSRF rotation, viewer/admin authorization, checkout provider response URL, test payment/webhook activation and period-end cancellation under configured sandbox services. No live guarantees are asserted here. Parent independently identified stale AdminDashboard capability claims and owns that correction.
