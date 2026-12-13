# Billing administration reads

OpenAPI1.22.0 additive administrator-only sandbox plan, current subscription, retained checkout and analytics reads. Run with an existing administrator token supplied only at runtime:

`postman collection run postman/collections/billing-administration --env-var base_url=http://localhost:8080 --env-var admin_access=<ephemeral-token> --no-report-events`

Do not persist/export credentials. All requests are read-only; no plan/subscription mutation, checkout initiation, provider query, refund or user modification occurs. Subscription detail is skipped if no retained provider subscriptions exist. Checkout payment fields must remain null: these records are reservations, not paid transactions. Analytics registrations count retained identity accounts within UTC dates; subscriber/cancellation totals are current snapshots. Revenue, historical growth, viewing and retention are not inferred.

Backend integration tests additionally check viewer rejection, literal wildcard/cursor/date validation, active-only unexpired entitlement counts, source field allowlists and no provider HTTP interaction. Browser tests use intercepted fixtures, explicitly separate from local API evidence. Organization-wide discovery is unavailable while CLI is signed out. Existing local clients remain compatible; no remote workspace publication is performed.
