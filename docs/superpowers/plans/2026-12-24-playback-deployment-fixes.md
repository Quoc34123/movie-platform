# Playback and deployment fixes

**Goal:** Correct sandbox return links after deployment, enable real SMTP configuration, and fix detail/player interactions.

**Architecture:** Keep the configured public origin as the trusted source for billing and email links. Pass SMTP settings through Compose. Correct frontend navigation, buffering events, positioning and native mobile fullscreen without changing API contracts.

**Scope:** Existing linked workspace; preserve the pending catalog transport fix. No account/password changes or real payment operations. Real email acceptance depends on owner-supplied SMTP credentials.

- [x] Add failing regressions for stale buffering, playback recovery, Safari fullscreen and detail entry scroll.
- [x] Fix player event handling, fullscreen support and center-button positioning; reset detail entry to the top on film changes.
- [x] Pass SMTP settings to API/worker; provide a repeatable public-origin configuration command and document deployment/old checkout limits.
- [x] Run focused tests, typecheck/build/lint and browser checks, then rebuild/redeploy affected containers and verify public origin configuration.
- [x] Report evidence and any SMTP/device acceptance still blocked by missing provider credentials or hardware.

## Evidence and limitations

- Frontend: 30 tests across PlayerControls, MovieDetailPage, MediaPlayerHls, CheckoutPages and catalog passed. Build/typecheck and targeted ESLint passed.
- Billing: 16 tests across StripeClientTests and StripePaymentTests passed using the existing local HTTP provider fixture, including configured ngrok/custom-domain return URLs. No real Stripe payment was initiated.
- Browser: actual Edge checks passed at 1280px and 390px for stable hover/press coordinates, accessible fullscreen enter/exit, and detail-entry scroll. The mobile run initially reproduced control-overlay interception; center play now stacks above controls and below settings.
- Native iPhone fullscreen has mocked WebKit API coverage; it still needs a physical Safari acceptance check. The browser fixture does not fetch media or produce audio; buffering has synthetic-event coverage.
- Live: web and health endpoint returned HTTP 200 through ngrok. API-1, API-2 and worker all received the current HTTPS public origin. Active .env is ignored by Git.
- The host exhausted RAM during an attempted Docker frontend build. Used a successful host production build to package the local web image; temporarily paused monitoring during API startup. Existing databases/volumes were retained.
- SMTP fields are now configurable, but all local environment files lack provider credentials. Real delivery cannot be enabled/accepted until those are supplied; Mailpit remains the default.
- Existing Stripe sessions and already-sent emails retain their original links. The README explains safe expiry/resend and the deployment origin command. Do not delete billing state to force new sessions.
- Installed Postman CLI does not support `postman status`; no API contract changed.
- Independent read-only review found no material correctness issue and identified the physical-device/real-SMTP acceptance limits above.
- Final public checks: web and health HTTP 200, public index matches the final production build, API-1/API-2/web healthy; Grafana/Prometheus restarted. Grafana was still starting at the final check.
