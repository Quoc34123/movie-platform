# Checkout payment status

Run `postman collection run postman/collections/checkout-payments --env-var base_url=http://localhost:8080 --no-report-events`.

Creates an isolated test account and authenticates using the real CSRF/cookie/bearer flow. Verifies a new account receives no fabricated receipt, caller identifiers cannot select a payment and anonymous reads are rejected. No checkout is created, no Stripe call is made for this account, and no real account is modified. Runtime-generated fixture passwords are not exported.

The corresponding backend BillingTests exercise paid/unpaid/expired, cross-account ownership, provider failure, pending reservation and reservation replacement/deletion. BillingSimulationTests runs the real Java Stripe HTTP adapter against the existing explicitly local Postman simulation, verifies actual returned amounts and checks payment reads never activate Premium. Live Stripe payment/card interaction is not part of these checks.

Contract: OpenAPI operation `latestCheckoutStatus`. This additive endpoint has no caller-controlled account or checkout id and returns no redirect URL, raw customer/card data or invoice. It describes the latest owned Checkout Session, not a refund ledger or complete transaction history. Organization-wide consumer lookup was skipped because CLI is signed out; local existing consumers remain compatible.
