# Account deletion request examples

These saved requests contain no assertions and have not been executed. The DELETE example permanently removes the authenticated Viewer and all local profiles/activity/sessions. Use only a disposable local account if choosing to run them. Never publish credentials or runtime collection variables.

Provide `base_url`, `email`, `password` in an untracked environment. `deletion_confirmation` is deliberately unset: inspect the target and disposable identity before explicitly setting it to `DELETE`. Run the examples individually when investigating errors; do not treat the collection as an automated test.

Intended sequence: CSRF/login/fresh CSRF, DELETE -> 202 with providerCleanup=pending and cleared cookies, old bearer /me -> 401. These describe the contract, not observed results. A 202 confirms local deletion and durable enqueue, not Stripe completion. A network error is ambiguous: attempt sign-in to establish whether the account remains before resubmitting. No automatic deletion retry.

Other contract cases, not executed: wrong current password/confirmation 400; Admin 403; missing bearer 401 (after valid CSRF); missing CSRF 403; per-account/IP limits 429; Redis/dependency outage 503 without local deletion. Password reset and logout races require runtime verification. Stripe closure and old/ambiguous checkout reconciliation require operator evidence, not this response.

Structural lint only: `postman collection lint postman/collections/account-deletion -f warning`. There is no CI runner for these destructive examples. The OpenAPI document is authoritative.
