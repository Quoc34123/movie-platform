# Watch progress request examples

These twelve saved requests include status, writer binding, persisted-position and Continue Watching assertions. Use a disposable local account/movie: they start playback and replace its progress with example positions. `python tests/journey/run.py` runs this collection on separately seeded disposable data; see [local acceptance](../../../docs/architecture/phase-05-06-local-verification.md) for results.

Supply `base_url`, `email`, `password`, `profile_id` and `movie_id` in an untracked local Postman environment. Keep credentials out of committed files. The account must be verified and Premium; the profile must be owned; the movie must be published with ready private Media and delivery keys configured. Runtime scripts capture bearer/CSRF/session/epoch values for the subsequent requests.

Sequence: CSRF -> login -> fresh CSRF -> start -> read current writer -> checkpoint 120/1000 -> Continue Watching -> read position -> seek backward to 30 -> finish at 960 (95% threshold) -> list without the finished movie -> close. The exact epoch is captured from start; the subsequent read never replaces it. GET history itself needs only ownership/authentication. PUT and start/close need CSRF. A new start invalidates the previous epoch even if Playback reuses its session UUID. Old sequences are idempotently ignored; stale epochs receive 409.

Contract: `backend/src/main/resources/static/api/v1/openapi.json`. Acknowledged checkpoints write directly to PostgreSQL. Redis buffering, performance and actual browser decoding are not established by these request examples.
