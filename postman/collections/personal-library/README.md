# Personal library contract checks

Run against the local real API after applying V19:

```powershell
postman collection run postman/collections/personal-library -e postman/environments/local.environment.yaml --no-report-events
```

The collection creates an isolated account with runtime-generated credentials,
performs the real CSRF/cookie/login handshake, reads empty history/continue
pages, verifies idempotent hides/deletes/clear, no-store responses and clear
CSRF protection. No existing user activity is changed. Do not export runtime
credential variables or publish credential-bearing run data.

Populated history, completed/hidden behavior, profile isolation and old-writer
rejection are covered by `LibraryApiTests` against PostgreSQL/Testcontainers.
External consumer discovery was not run through the installed CLI 1.75
(`status` is unsupported); existing request/response shapes are
preserved and the new delete/read contracts are saved in the repository.
