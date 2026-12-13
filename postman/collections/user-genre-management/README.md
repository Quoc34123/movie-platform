# User directory and genre management

Read-only saved checks for OpenAPI 1.21.0 administrator user list/detail and exact genre usage. Existing genre name-only CRUD is covered by backend integration tests and intercepted browser fixtures; live runs do not create/delete any user or genre.

`postman collection run postman/collections/user-genre-management --env-var base_url=http://localhost:8080 --env-var admin_access=<ephemeral-admin-token> --no-report-events`

Do not persist or export the token or administrator credentials. The collection needs an existing account (the authenticating admin ensures this) and optionally a genre; usage is skipped when the catalog has none. A runtime variable chains a safe opaque reference, not a sensitive credential. Tests check authentication, private no-store responses, bounded safe field allowlists, role/verification filters, invalid roles and actual dependency counts.

Existing operator-only privilege provisioning is unchanged. There are no administrative role/suspension/deletion APIs, no new cross-account billing reads, and no provider calls. Organization-wide consumer lookup is unavailable while the CLI is signed out; additive local contracts and existing clients are preserved. No remote workspace publication is performed.
