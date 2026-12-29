# TMDB TV series imports

Variables: `base_url`, `access_token` (admin, never commit its value), `series_query`, `tmdb_tv_id`.
The CSRF request saves `csrf_token`. Reads use the real configured TMDB provider when run against a live API.
Enqueue is skipped unless `allow_series_import=true`; it creates drafts and saves `series_job_id`.
Status is skipped without a job ID. Run it again to observe progress; a pending status is not proof of completion.

Authored simulation: TV ID 77, query Fixture, two regular seasons and three episodes, plus an excluded special.
The Java integration suite exercises the worker and verifies the actual PostgreSQL hierarchy, no partial writes,
namespace separation, concurrent requests, retries and stale delivery. The saved collection checks the HTTP contract.
No provider token, access token or account password belongs in committed environments.
