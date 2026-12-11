# Free trailer request examples

These ten HTTP examples have no test assertions and have not been executed for this slice. They deliberately start/renew/close a trailer and submit denied-operation examples; use disposable local data when choosing to run them.

Provide `base_url`, `email`, `password`, `profile_id` and `movie_id` in an untracked environment. Use a verified Free account with an owned profile and a published movie that has a ready Media asset uploaded with `kind: "TRAILER"`. Delivery keys must be configured. Credentials and tokens must stay out of committed files. Runtime scripts chain CSRF/bearer/session values; no cloud workspace publication is needed.

Intended sequence/statuses: CSRF/login/fresh CSRF -> trailer start 201 (`mode=TRAILER`, `writeEpoch=null`) -> renew 200 -> trailer checkpoint denied 404 -> close 204 -> missing-mode full start denied 403 for Free -> invalid mode 400 -> anonymous start 401. These statuses describe the contract, not observed execution evidence. If using a Premium account, the full-start example may create a session; close its returned ID explicitly afterward.

For Admin upload, the existing `POST /api/v1/admin/media/uploads` now accepts optional `kind` FULL/TRAILER (missing/null defaults FULL). Use a separate legal clip for TRAILER, not the full source. The stored type is returned on grant/asset inspection and cannot be edited through the API. Upload/confirm/process uses the existing Media workflow.

OpenAPI defines the additive mode/kind fields. Viewer-supplied mode never classifies the asset; the server selects the matching ready kind and rechecks it before media delivery. Runtime security, cross-asset/cache behavior and browser playback remain unverified in this slice.
