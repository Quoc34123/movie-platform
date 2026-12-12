# Free trailer request examples

These ten saved requests include contract status assertions, trailer mode/writer checks and renewal binding. They deliberately start/renew/close a trailer and submit denied operations; use disposable local data. `python tests/journey/run.py` supplies separate run-owned data and runs this collection. See [current local acceptance](../../../docs/architecture/phase-05-06-local-verification.md) for actual results and limits.

Provide `base_url`, `email`, `password`, `profile_id` and `movie_id` in an untracked environment. Use a verified Free account with an owned profile and a published movie that has a ready Media asset uploaded with `kind: "TRAILER"`. Delivery keys must be configured. Credentials and tokens must stay out of committed files. Runtime scripts chain CSRF/bearer/session values; no cloud workspace publication is needed.

Sequence/status assertions: CSRF/login/fresh CSRF -> trailer start 201 (`mode=TRAILER`, `writeEpoch=null`) -> renew 200 -> trailer checkpoint denied 404 -> close 204 -> missing-mode full start denied 403 for Free -> invalid mode 400 -> anonymous start 401. Use a verified Free account: a Premium account would fail the full-denial assertion and may create a session that needs explicit closure.

For Admin upload, the existing `POST /api/v1/admin/media/uploads` now accepts optional `kind` FULL/TRAILER (missing/null defaults FULL). Use a separate legal clip for TRAILER, not the full source. The stored type is returned on grant/asset inspection and cannot be edited through the API. Upload/confirm/process uses the existing Media workflow.

OpenAPI defines the additive mode/kind fields. Viewer-supplied mode never classifies the asset; the server selects the matching ready kind and rechecks it before media delivery. Backend tests and the browser journey supply separate runtime evidence; this collection alone does not verify warm-cache delivery or video decoding.
