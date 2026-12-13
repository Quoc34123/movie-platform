# Session integration audit

Run against the real local proxy with `base_url`, `audit_email` and `audit_password` injected at runtime for an existing authorized account. Do not save credentials in this collection or export resolved variables/cookies. Use `--no-report-events` for local evidence.

Seven assertions establish CSRF privacy, existing-account login, CSRF reacquisition, rejection of an invalid bearer on the otherwise-public refresh endpoint, successful cookie-only refresh, protected account access and audit-session logout. This does not wait for a real token to expire; frontend transport regressions separately cover the expired-read/concurrent-refresh behavior. No catalog/account/payment data is changed and no mail is sent. Login/refresh/logout create, rotate and close the dedicated test session.
