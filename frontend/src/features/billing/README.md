# Pricing

`PricingPage` consumes `/api/v1/billing/plans` for cards, prices in minor units, billing intervals, comparison and feature lists. It deliberately rejects legacy-only catalog responses instead of extracting a price from prose. The server currently supports Free and a single monthly Premium sandbox tier, so there is no yearly switch, invented discount or recommended badge.

Current subscription is read only for signed-in accounts. Plan selection stays disabled if that read fails, the session expires, email is unverified or billing is unconfigured. The action re-reads subscription and catalog before navigating to `/checkout?plan=premium`. Existing subscriptions lead to Account Subscription, including the existing confirmation flow for cancellation at period end. Only verified provider state grants Premium; no return URL is interpreted as payment success.

Account changes remount the experience, reads discard canceled responses and actions check component lifetime before updating or redirecting. Reauthentication clears stale App account state through the callback wired by App, so the login route can display its form.

The backend catalog describes the fixed policy already enforced by StripeClient (USD 1000 minor units, monthly); those values share constants with checkout price validation. Provider misconfiguration still fails safely at checkout. Simultaneous playback uses the same shared constant as playback enforcement. Two sessions are not a promise of two registered devices; resolution depends on each title's source.

Run unit tests with `vitest run src/features/billing`. `node tests/pricing.mjs` from frontend verifies the built localhost:8080 UI using explicitly intercepted API scenarios, including responsive overflow, guest redirect, retry, existing subscriptions, hosted destination and expired-session recovery. Real catalog/auth constraints are separately recorded in the billing-sandbox Postman collection and backend BillingTests.

## Checkout and payment verification

`CheckoutPage` is protected and uses the real catalog, signed-in account and subscription read. The terms checkbox and fresh catalog/subscription checks precede the existing durable checkout API. Prices and features changing after review require agreement again. Synchronous form submissions are guarded before React renders the loading state. Responses after owner/plan changes are discarded. Only the existing allowlisted Stripe test-hosted URL is followed; no raw card or billing-address form exists here.

The catalog is not a tax/localized-currency quote. The checkout summary labels the base subtotal and delegates unknown discounts, applicable taxes and the final payable total to hosted Stripe. No promo-code API exists. The checkout reference and actual totals become available through the new read-only owned receipt API. These limitations are displayed rather than replaced with invented zero amounts, invoice IDs or payment-method badges.

`PaymentResultPage` uses `GET /billing/checkout/status` for every outcome. `/payment/success`, `/payment/failed`, `/payment/pending` and `/payment/cancelled` are presentation entry points, never verdicts. A cancellation return merely means the browser left Stripe; an unpaid session can still be open. Stripe card declines stay in hosted checkout; provider/API verification failures are not called declines. Expired provider sessions show an unsuccessful-checkout state. Legacy `/subscription?checkout=returned` is redirected to verification so existing hosted sessions remain compatible.

Successful receipt means the provider reports a complete paid session (or no-payment-required with a verified zero total); it does not grant entitlement. When the local subscription is Free or incomplete, the UI separately waits for activation. Non-overlapping polling makes at most six checks, five seconds apart, and stops on errors, unmount, owner changes or activation. A manual status check only reads. If a payment-initiation response is ambiguous, the user is directed to check status; no automatic second mutation is issued.

The backend retrieves only the durable account-owned session, validates id/test-mode/subscription-mode/client-reference binding, bounds amounts, and fences the database reservation after the remote read. It returns no raw card/customer data or redirect URL. This endpoint describes the latest checkout, not a transaction/refund ledger or original invoice-period history. The validity date is explicitly the current provider-confirmed subscription period.

Explicit checkout retries validate cached provider sessions: open/unexpired sessions retain the same durable attempt; completed sessions are reconciled rather than charging again; confirmed expired sessions allow a fenced fresh reservation even during the existing local expiry buffer. Unknown provider state fails closed. New billing navigation focuses its main landmark and starts at the top; polling/manual refresh never resets the reading position.

Provider contract references: [Stripe Checkout Session](https://docs.stripe.com/api/checkout/sessions/object), [Retrieve Session](https://docs.stripe.com/api/checkout/sessions/retrieve). The project keeps its existing pinned Stripe version. Integration is exercised using the saved local Postman simulation; this is not live Stripe card-processing certification.

`node tests/checkout.mjs` from frontend tests the built UI with explicit API/gateway fixtures, including required terms, synchronous duplicate submits, pending/activation polling, misleading URL parameters, failed verification/retry, cancellation/expiry, existing subscriptions, hosted redirect and intended guest destination. No real payment is made.
