# Billing sandbox implementation

Spec: `docs/superpowers/specs/2026-12-06-billing-sandbox-design.md`.
Base: `bd121f7`, branch `feature/billing-sandbox-subscriptions`, existing isolated worktree.

1. Record API contract and saved requests; add failing Billing integration tests for checkout, inbox/jobs, subscription and cancellation. Observe RED.
2. Implement V11 Billing tables, Identity verified-account facade, bounded Stripe HTTP client, signature verifier, authenticated API and narrowly scoped CSRF exception. Add worker handlers and fenced subscription projection. Observe GREEN, including real HTTP contract fixtures.
3. Add Pricing/Subscription UI with permanent test banner and safe hosted redirect. Test return URL does not imply activation; cancellation remains pending until provider confirmation. Run frontend tests/lint/build.
4. Run full backend verification and contract/collection lint. Record actual results and remaining live sandbox gap in verification docs/roadmap. One fresh whole-branch reviewer, one tested fix pass if needed. Commit, push, create PR against develop and inspect CI through completion.

Provider simulation derives from the linked official contract and is not provider-certified. Run local Postman simulation when supported; use the same real Java HTTP client in integration tests. No external provider resources or secrets are created or published.
