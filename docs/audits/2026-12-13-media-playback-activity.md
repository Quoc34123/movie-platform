# Media, playback and personal activity integration audit

Date: 2026-12-13. Evidence: static frontend/backend/OpenAPI inspection. No browser, storage/provider calls, live writes or heavy tests run by this audit. Existing dirty files were preserved. Read repository `postman/skills/api-engineer/SKILL.md`; no API contract or transport changed.

## Findings

### P2 — refreshed admin preview did not recover from expiry or fatal HLS failure (fixed; tests pending parent verification)

`frontend/src/features/media/library/MediaDetailsDrawer.tsx:21` replaces its preview grant while retaining the preview component at line 29. Backend `media/internal/MediaDelivery.java:34` returns the same manifest URL for repeated grants. `frontend/src/features/media/MediaPlayer.tsx:29` disposes the video at expiry, and line 39 disposes it on fatal failure; its initialization effect at line 85 depends only on URL and failure text. Reissuing access therefore changed the deadline/cookie but left an empty video and the old error message. Clicking Preview video after the advertised two-minute expiry could not restart it. Refresh status/close drawer happened to recover by unmounting.

Fix: `frontend/src/features/media/MediaPreview.tsx` keys the nested player by URL and grant expiry; the drawer also increments a preview generation on every successful explicit request, recovering even if an immediate retry returns identical fields. This resets only explicitly issued administrator previews; viewer renewal continues retaining current playback position. Added native-expiry and fatal-HLS recovery regressions in `MediaPreview.test.tsx`, including fresh-expiry teardown, plus identical-grant retry in `library/MediaLibrary.test.tsx`. Parent coordinates execution.

### P3 / lifecycle limitation — final position on full document exit is best effort

`frontend/src/features/playback/WatchPage.tsx:58` installs pagehide/visibilitychange flushing, but `progressRecorder.ts:32` places the write on a promise queue and `services/identity.ts:94` uses ordinary fetch without keepalive. On navigation/tab close the browser may discard that queued/in-flight request, leaving the preceding ten-second checkpoint. SPA unmounts do order save before close. No deterministic live failure was reproduced; this is a transport guarantee limitation, not evidence that normal interval/pause saves fail.

If reliable unload checkpoints become a requirement, add a dedicated bounded keepalive PUT path using existing bearer/CSRF material, and test server authorization, refresh failures and queue ordering. `sendBeacon` is not a direct replacement: this contract requires PUT plus bearer/CSRF headers. A queued refresh or CSRF fetch can itself be interrupted, so merely adding keepalive to the last fetch does not establish delivery. No transport change made.

## Action inventory and contract alignment

| UI action | API / implementation | Inspection result |
|---|---|---|
| Admin media search, kind/state/movie filters, refresh, next/newest page | GET `/api/v1/admin/media/assets`; `MediaUploads.list` | Real server filtering; 20-row keyset pages; UUID cursor ordered by created time and ID. No fabricated media inventory. |
| Inspect metadata, copy reference, linked movie edit | GET `/admin/media/assets/{id}`; clipboard; admin movie route | Reads persisted asset; signed source URL is not displayed. Copy copies ID only. |
| Choose/drop MP4, source kind and existing movie UUID; create grant | POST `/admin/media/uploads`; `MediaUploads.create` | Both sides validate MP4/1 GiB/kind; backend checks movie existence and filename. New library uploader passes filename. |
| Upload, cancel, confirm/recover lost confirmation | Presigned storage PUT, POST `/admin/media/assets/{id}/complete` | Browser omits credentials, blocks redirects, allows signed content-type/write-once headers; browser supplies forbidden Content-Length from File body. Backend signs expected length/type/If-None-Match and HEAD-verifies bytes/type/ETag. Cancel does not claim deletion. Uncertain grant creation blocks blind reupload. |
| Admin preview | POST `/admin/media/assets/{id}/preview`; private HLS media path | Explicit request only for ready assets; cookie grant and same-origin constrained manifest. Expiry/fatal recovery fixed above. |
| Full movie or trailer start, profile selection | POST `/playback/sessions` | Backend checks owned profile, active login, verified email, published movie, correct ready FULL/TRAILER asset; Premium required for FULL only. Two-session limit enforced server-side. |
| Renew, Stop, route/profile teardown | POST `/playback/sessions/{id}/renew`, DELETE session | Sessions owned by account **and** login session. Renew rechecks entitlement/media; frontend renews ahead of deadline and stops with recovery links if denied. Ordered lifecycle closes previous sessions before new starts. |
| Play/pause/seek/volume/mute/rate/fullscreen/quality/audio/subtitle controls | Native video/HLS engine | Local player actions; quality/tracks come from actual media. No API for nonexistent tracks is invented. HLS fatal failure requires explicit restart; no hidden unbounded retry. |
| Restore and save progress | GET/PUT `/profiles/{profileId}/watch-progress/{movieId}` | Full playback start establishes writer epoch; frontend sequences writes; backend checks owned profile/login/session/movie/asset/manifest/epoch and ignores older sequences. Completion is 95%; completed films restart at zero. Trailers never create recorder writes. |
| Watchlist save/remove (detail, home, discovery) | PUT/DELETE `/profiles/{profileId}/my-list/{movieId}` | Backend ownership/published-film checks; idempotent save and 500-film cap. Detail membership follows all pages with repeat-cursor guard; home/discovery buttons track successful saves for current mounted profile. |
| Watchlist, Continue Watching and History pagination/retry/refresh | GET my-list/continue-watching/watch-history | Real 20-row pages, dedupe/repeated-page guard, account/profile/kind key isolation; search/sort/date/completion filters explicitly apply to loaded entries. Backend filters unavailable unpublished films while preserving underlying cursor traversal. |
| Hide continue entry, remove history entry, clear history | DELETE continue-watching/{movieId}, watch-history/{movieId}, watch-history | Hide preserves resume/history; remove/clear delete stored resume records. All scope to owned profile. UI confirms history deletion, serializes mutations and rolls back failed optimistic removal. |

## Security, supported scope and evidence limits

`catalog/internal/CatalogSecurity.java:15` protects `/api/v1/admin/**` with ADMIN; general security requires authentication elsewhere. Identity security config installs CSRF for mutations. Frontend `IdentityClient` sends bearer plus same-origin cookies/CSRF, disables cache and refreshes protected 401 responses once. Backend playback media authorization also reevaluates login, verification, subscription, publication and ready media while serving viewer requests (`PlaybackSessions.permits`). No profile ownership/subscription bypass was identified in this source inspection.

Source file replacement/deletion, image uploads, episode associations, separate subtitle/audio uploads and series navigation are explicitly unavailable in the media/library/player UI. Backend supplies movies and MP4 FULL/TRAILER sources. Development home/discovery previews are gated by `import.meta.env.DEV`; demo save actions avoid server writes and demo trailers show artwork rather than creating sessions with fictional IDs.

Relevant controller paths exist in `backend/src/main/resources/static/api/v1/openapi.json`: watch progress, continue watching, history, my-list, playback session lifecycle, admin media list/detail/create/complete/preview. This was path/schema inspection, not a comprehensive machine contract validation. Existing saved Postman collections cover media-upload, media-upload-admin, playback-sessions, watch-progress and personal-library; none were executed here. Storage CORS/signed-header behavior, provider expiry, real transcoding, edge-cookie routing, native browser media behavior, simultaneous device concurrency and production configuration remain unverified by this audit.
