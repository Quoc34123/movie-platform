# Account deletion request examples

These five saved requests include status, pending-cleanup acknowledgement and old-bearer revocation assertions. DELETE permanently removes the authenticated Viewer and all local profiles/activity/sessions. Use only a disposable local account. Never publish credentials or runtime collection variables. `python tests/journey/run.py` creates a separate disposable account for this collection; see [local acceptance](../../../docs/architecture/phase-05-06-local-verification.md) for results.

Provide `base_url`, `email`, `password` in an untracked environment. `deletion_confirmation` is deliberately unset: inspect the target and disposable identity before explicitly setting it to `DELETE`. The owned journey runner supplies it only for its fresh disposable account.

Asserted sequence: CSRF/login/fresh CSRF, DELETE -> 202 with providerCleanup=pending, old bearer /me -> 401. Backend tests separately require cookie clearing and atomic deletion. A 202 confirms local deletion and durable enqueue, not Stripe completion. A network error is ambiguous: attempt sign-in to establish whether the account remains before resubmitting. No automatic deletion retry.

Other contract cases are exercised by backend tests: wrong current password/confirmation 400; Admin 403; missing bearer 401 (after valid CSRF); missing CSRF 403; revoked/expired login 401. Per-account/IP limits 429, Redis/dependency outage behavior and password-reset/logout races need their separate scenarios. Real Stripe closure and old/ambiguous checkout reconciliation require provider/operator evidence, not this response.

Structural lint: `postman collection lint postman/collections/account-deletion -f warning`. The disposable local journey is the runtime runner; there is no CI runner for this destructive collection. The OpenAPI document is authoritative.
