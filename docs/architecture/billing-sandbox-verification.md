# Sandbox Billing verification

## Real Stripe test-mode acceptance — 2026-12-12

A verified viewer completed hosted Checkout with a Stripe test card through the
local app and an HTTPS ngrok tunnel. Stripe delivered
`customer.subscription.created` to the configured webhook (HTTP 204); the
durable `billing.sync` job succeeded on its first attempt and projected an
active Premium subscription. The viewer then requested period-end cancellation
(HTTP 202). Stripe delivered a second subscription event (HTTP 204), and both
the `billing.cancel` and follow-up `billing.sync` jobs succeeded on their first
attempt. The local account is active with `cancel_at_period_end=true`,
`cancellation_pending=false` and a future period end. A read-only Stripe API
lookup confirmed test mode, active status and `cancel_at_period_end=true`.

The Checkout redirect initially failed in the browser because Stripe returned
`/g/pay/cs_test_…` while the frontend accepted only `/c/pay/…`. The redirect
allowlist now accepts those two Stripe test Checkout paths. Its regression test
failed before the fix and passed afterward; frontend lint and build passed, and
the rebuilt web container served the updated bundle. A second regression
removed the stale "activation waits" message once the provider projection
reports Premium; it also failed before the fix and passed afterward. The final
targeted frontend run passed five tests across the Billing page and redirect
suites, with lint and build passing, and the web container serving the final
bundle.

This confirms the real-provider checkout, signed delivery, worker projection and
period-end cancellation path. Failed-payment behavior, duplicate/out-of-order
real delivery, test-clock expiry and actual provider closure on account deletion
still need provider acceptance evidence. Phase 05 remains open until those gates
are resolved.

The earlier [Phase 05/06 local acceptance](phase-05-06-local-verification.md)
adds browser/worker checkout, cancellation and deletion cleanup against the
local HTTP stand-in, plus saved API assertions. The real-provider check above
supersedes its checkout and event-delivery limitations; the original record below
is historical.

Scope: local Billing implementation and official-contract HTTP simulation. **Real Stripe sandbox checkout and event delivery have not been verified: no account credentials were supplied.** No real payments, viewer player or production payment readiness is claimed.

## Runtime

```text
Verified account -> durable checkout attempt -> hosted Stripe test checkout
Stripe signed event -> bounded raw-body verification -> PostgreSQL inbox + job -> 204
Worker -> current Stripe subscription -> checkout binding + generation fence -> local membership
Account cancellation -> durable job -> Stripe cancel_at_period_end -> confirmed projection
```

- V11 owns `billing_accounts` and `billing_events`; UUID account references have no cross-module FK. `identity.VerifiedAccounts` owns the verification lookup. `billing.BillingEntitlements` exposes only the PostgreSQL-backed decision; playback must additionally check verification, ownership, device/session and playable media.
- API only accepts configured `sk_test_` keys, one server-selected USD 10.00/month price and quantity one. Pinned provider version `2025-06-30.basil`; period end comes from the subscription item. HTTP redirects are disabled; connection/read timeouts 2/3 seconds, response cap 64 KiB, body-read deadline 5 seconds. Unsupported price projects inactive rather than retaining an old Premium grant.
- No database transaction spans a provider HTTP call. Checkout uses a persisted UUID/idempotency key; webhook inbox and deduplicated job commit together. A generation update fences competing refreshes. Unknown/replaced checkout metadata cannot introduce a subscription.
- One 60-minute hosted session is reserved locally for 65 minutes. Before recycling an expired session with a known provider ID, retrieve it and reconcile completed subscriptions. Nonterminal subscriptions block another checkout even after local entitlement expiry. Retries use the original absolute provider expiry; if the first request never reached Stripe and its minimum creation window has passed, creation may fail until the local reservation expires (after roughly 30 minutes of failed initial creation attempts). Never replace the key prematurely to hide this condition.
- Signed snapshot `customer.subscription.created/updated/deleted` events trigger current-state reads; unsupported event types return 204 without jobs. Verify exact bytes and five-minute timestamp window, allow rotating `v1` signatures, reject live events and oversized bodies. Exactly POST `/api/v1/billing/webhooks/stripe` has its own stateless CSRF-exempt security chain. Account writes retain Identity's cookie/header CSRF rule, including real bearer tokens.
- Entitlement requires `active` and a future period end; trialing, past_due, paused, unpaid, canceled and unsupported states deny. Cancellation stays pending until provider confirms; paid access lasts through period end. Existing valid grants retain their recorded deadline during provider outages.
- Job payloads contain only event/account references. Jobs retry with the existing durable queue policy, then become failed and require operator attention. Automated long-term reconciliation, webhook-loss guarantees, account deletion/cancellation orchestration and provider test-clock scenarios remain later roadmap work. No infinite-retry guarantee is claimed.

## Repeatable evidence

1. Backend targeted suite: `cd backend; .\mvnw.cmd -B -Dtest=BillingTests,StripeClientTests test` (Windows), or `./mvnw ...` on Linux.
2. Start `postman simulation run postman/simulations/billing-sandbox/billing-sandbox.sim.yaml --port 43701 --output ndjson --no-history` from repository root. Set `MOVIE_STRIPE_SIMULATION_URL=http://127.0.0.1:43701/stripe`; run `BillingSimulationTests`. This optional suite starts an isolated PostgreSQL/Redis and real HTTP application, executes three saved public Postman requests, then checkout/dedup/projection/cancellation through the actual Java provider HTTP client. CI runs this separately; the ordinary backend suite skips it when the variable is absent.
3. Read simulation `request` events to verify real `/v1/prices`, checkout and subscription HTTP calls, including provider cancellation. The fixture validates Stripe's 30-minute-to-24-hour creation window after a deliberate 1.1-second price lookup, and completes checkout immediately; it does not reproduce a browser/card interaction. Its source contract, assumptions and unverified provider behavior are in `postman/simulations/billing-sandbox/`.
4. `postman spec lint backend/src/main/resources/static/api/v1/openapi.json --issueType=syntax --no-report-events`; lint both Billing saved collections and the provider subset contract. Account collection requires an ephemeral verified account access token in `billing_access_token`; do not export credentials.
5. Frontend: `npm test`, `npm run lint`, `npm run build`. Tests cover the sandbox warning, unverified checkout denial, return URL without activation, pending cancellation and strict hosted redirect allowlist.

Targeted backend tests cover stable checkout retry, completed-session reconciliation, immediate replacement after terminal cancellation, current-state projection, duplicate inbox/job, transaction rollback, wrong binding, superseded worker fencing, period expiry, terminal cancellation, forged/stale/live webhooks, anonymous/foreign account reads and real bearer CSRF denial. Client HTTP fixtures cover pinned version/headers/form/idempotency, wrong/live data, invalid/oversized/provider-error responses and rejecting live keys/non-Stripe endpoints.

## Connecting an actual sandbox

Set only untracked environment values: `MOVIE_STRIPE_SECRET_KEY`, `MOVIE_STRIPE_PRICE`, `MOVIE_STRIPE_WEBHOOK_SECRET` and the canonical `MOVIE_PUBLIC_URL`. Create a recurring USD 10.00/month test price with no trial. API containers need webhook secret; API and worker need test API key and price. Workers do not need webhook signing secret.

Register a snapshot webhook destination for the three subscription event types and forward to `/api/v1/billing/webhooks/stripe`, using the signing secret of that exact destination/listener. For local development use Stripe CLI forwarding or a managed public tunnel. Keep test credentials outside Git and chat. On HTTPS keep secure cookies enabled; plain HTTP localhost requires the existing explicit local cookie setting.

Acceptance still needed: hosted test-card checkout, real signature/event delivery into the durable worker, duplicate/out-of-order delivery, failed payment, cancel-at-period-end and test-clock expiry. Record this evidence before checking off the complete Billing roadmap item. Source references are in the design document.

## Recorded local result (2026-12-06)

- Full backend `clean verify`, `-Xmx512m`, context cache size 2, simulation enabled: 38 suites, 175 cases; 166 executed, 9 opt-in media skips, zero failures/errors. The 17 Billing cases include the real HTTP simulation and provider-expiry regression.
- Three public saved Postman requests/assertions passed against the real HTTP API; simulation logs prove provider checkout and cancellation POSTs returned 200 after the expiry fix. The new strict fixture reproduced a 400 before the fix.
- Frontend: 21 tests across five files, lint and production build passed. Both Billing saved collections and both application/provider OpenAPI contracts linted without issues. Gitleaks: no leaks.
- One fresh whole-branch review found the minimum-expiry issue; the regression failed before the 60/65-minute correction and passed in the full suite afterward. No other review findings were reported. Real Stripe sandbox acceptance remains open.
