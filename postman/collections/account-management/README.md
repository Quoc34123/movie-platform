# Password change contract checks

Run against the updated local API:

```powershell
postman collection run postman/collections/account-management -e postman/environments/local.environment.yaml --no-report-events
```

Creates an isolated account with runtime-generated credentials. Verifies current-password rejection, CSRF protection, successful credential change, immediate old-session revocation, old-password rejection and new-password login. Never targets an existing user. Do not export credential variables or publish credential-bearing run output.

PostgreSQL/Redis Testcontainers tests also verify all sessions/refresh cookies are revoked, pending email material is invalidated, invalid Unicode/UTF-8 length is rejected and failure leaves the session intact. External organization-wide consumer discovery is unavailable in the unauthenticated local CLI setup; the new endpoint is additive and existing contracts remain unchanged.
