# Sandbox billing

Next roadmap slice: Phase 05 hosted checkout, signed webhooks, subscriptions and cancellation. Stripe is an implementation choice, not a previously supplied requirement. Only test mode is supported. No card details pass through this application.

## Contract and state

- GET `/api/v1/billing/plans`: public, conspicuous sandbox notice, configured monthly Premium price or unavailable.
- POST `/api/v1/billing/checkout`: authenticated account with verified email, CSRF required, server-selected price and return URLs. Persist one checkout attempt before calling Stripe with that attempt as its idempotency key. Repeated/concurrent requests reuse it. Session expires after 60 minutes; reserve it for 65 minutes, leaving room above Stripe's 30-minute minimum at provider creation. Do not offer another checkout while a nonterminal subscription exists.
- GET `/api/v1/billing/subscription`: authenticated account only; status, period end, cancellation requested/scheduled, Premium entitlement. PostgreSQL is authoritative; active status and an unexpired period are both required. A return URL never grants access.
- POST `/api/v1/billing/subscription/cancel`: CSRF required, transactionally enqueue cancellation; return 202. Worker performs cancel-at-period-end with a stable provider idempotency key. Retain paid access through the stored period end.
- POST `/api/v1/billing/webhooks/stripe`: only CSRF exception, no JWT; raw-body HMAC SHA256 and five-minute timestamp tolerance, bounded body, test-mode snapshot events only. Persist event ID and subscription ID plus a deduplicated job in one transaction before 204. No provider HTTP call on acknowledgement. Other unsafe routes still require CSRF, including bearer requests.

## Boundaries and failure handling

Identity exposes verified-account lookup through its public root contract. Billing owns checkout attempts, account projections and webhook inbox. Job payloads contain only UUID/event references. No cross-module SQL. Worker retrieves current subscription from Stripe rather than applying event snapshots; verifies test mode, server price, quantity, currency and locally issued checkout metadata. A per-account generation fences concurrent projections; a superseded worker retries. Stale events for a replaced checkout cannot replace the current subscription. Provider calls are outside database transactions, bounded by timeouts and response-size limits. API keys must start `sk_test_`; production endpoint fixed to HTTPS Stripe, alternate loopback endpoint allowed only under explicit test profile. Missing configuration fails 503 when billing is used.

Pin Stripe API version 2025-06-30.basil; read period end from the single subscription item. No trial/grace access; non-active states deny Premium. Real sandbox credentials are not present in this workspace, so real Stripe delivery/checkout remains an explicit acceptance gap; official-contract HTTP simulation is evidence of local integration only. Pricing and subscription UI show a permanent sandbox banner. Admin Upload UI remains the following slice.

## Sources

- https://docs.stripe.com/api/checkout/sessions/create?api-version=2025-06-30.basil
- https://docs.stripe.com/api/subscriptions/object?api-version=2025-06-30.basil
- https://docs.stripe.com/webhooks
- https://docs.stripe.com/billing/subscriptions/cancel

Verification: forged/expired/live webhook, duplicate delivery, atomic inbox/job commit, current-state refresh, wrong binding/price, provider outage/retry, cancellation idempotence, expiry, ownership, verified-email and CSRF gates; frontend sandbox/return-state checks; saved requests and OpenAPI lint; full backend/frontend suite and CI. No production payment or webhook-loss guarantee claimed.
