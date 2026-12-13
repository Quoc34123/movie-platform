# Media library

Read-only checks for OpenAPI 1.20.0 `GET /api/v1/admin/media/assets`. Run with Postman CLI against the local app and a short-lived, in-memory administrator bearer token:

`postman collection run postman/collections/media-library --env-var base_url=http://localhost:8080 --env-var media_access=<runtime-token> --no-report-events`

Never save or export the token or administrator password. The requests do not create uploads, mutate catalog records, issue playback grants, or contact storage providers. They check authentication, no-store metadata, bounded results and real filter validation. Backend integration tests additionally cover viewer rejection, cursor continuation, literal wildcard search, Unicode original names and no provider calls. Browser tests use explicitly intercepted fixtures for uploads and previews; they do not prove a live provider transfer.

Organization-wide dependency lookup is unavailable while the CLI is signed out. Existing local clients remain compatible: original filename is optional and legacy constructors are retained. No external workspace publication is performed.
