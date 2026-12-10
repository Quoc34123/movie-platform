# Admin media upload

Continue Phase 05 with the Admin Upload UI named as the following slice in the Billing spec. Use the existing React/CSS Modules application and existing Media APIs. No backend contract changes.

At `/admin/uploads`, only an authenticated ADMIN sees upload tools. Anonymous visitors go to login; Viewers see an access denial without issuing Media requests. Backend authorization remains authoritative.

An administrator supplies an existing movie UUID (drafts supported) and an MP4 of 1 through 1,073,741,824 bytes. Create a grant using the authenticated client, then PUT the file directly to its signed URL without application credentials. The browser supplies Content-Length from the File body; preserve other signed headers. Validate grant metadata and expiry before PUT. Never display or persist signed URLs. Show progress and allow aborting the transfer on navigation. Complete only after successful PUT. On uncertain transfer or completion failure, retain the asset ID and offer completion retry without creating another grant or overwriting an object.

Allow lookup of an asset UUID after reload. Display pending_upload, uploaded, processing, ready, failed and abandoned accurately; a Refresh button retrieves server state. Show expiry and safe recovery advice. Failed assets require a new upload; no new retry API is invented.

Ready assets can request a private two-minute preview. Use native HLS when supported or lazy-loaded hls.js; only same-origin `/media/hls/` manifests from the API are accepted. Dispose players on replacement/navigation and stop playback at expiry. An explicit preview action requests a fresh grant. No automatic privilege renewal or Viewer playback.

Implementation choices: manual movie/asset UUID entry avoids inventing an Admin Catalog browser; explicit refresh avoids background polling. English UI and existing styles apply. Browser CORS must permit the actual frontend origin and signed PUT headers; real browser CORS remains an acceptance check. Vite must proxy `/media` for HttpOnly preview cookies.

Acceptance: service tests for authenticated/CSRF requests, refresh and isolated direct PUT; UI tests for upload/confirmation recovery, state/expiry/role controls and preview lifecycle; frontend suite/lint/build, review and honest evidence. Real browser/MinIO playback remains unverified unless actually exercised.

Sources: [hls.js embedding and native fallback](https://github.com/video-dev/hls.js#embedding-hlsjs).
