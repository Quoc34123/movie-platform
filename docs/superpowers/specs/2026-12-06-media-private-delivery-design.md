# Private Media delivery

## Intent and scope

Continue Phase 05 after private HLS processing: demonstrate that authorization precedes every cached playlist/segment delivery, with no public object-store bypass. Existing requirements authorize implementation without another design approval round.

This slice provides Admin preview only. Billing, verified-viewer entitlements, device sessions and the player belong to subsequent slices; no Viewer can obtain a full-film grant here. Cloudflare/R2 deployment remains Phase 08 work. The local Nginx gateway is an implementation choice, using the existing Compose stack rather than introducing a second cloud runtime before credentials/deployment exist.

## Contract and trust boundaries

- `POST /api/v1/admin/media/assets/{id}/preview`: Admin JWT + CSRF; only ready/playable assets. Return `manifestUrl`, `expiresAt`; set a host-only `movie-media` HttpOnly/SameSite=Strict cookie scoped to exactly `/media/hls/{asset}/{attempt}/`, 120 seconds, Secure by default. All responses are no-store. Never return an S3 URL or original.
- Cookie is a versioned HMAC-SHA256 capability with purpose `admin-preview`, fixed asset and processing attempt, absolute expiry. A dedicated signing key stays in the API. Another independent shared key authenticates the gateway. Missing/malformed configuration fails closed. No token in query strings or access logs.
- Only generated `master.m3u8`, `{height}/index.m3u8`, `{height}/segmentNNNNN.ts` paths are accepted. Canonical lowercase UUIDs, no query, encoding, dot segments, duplicate separators or originals. Verify signature/expiry before database lookup, and require the current ready/playable manifest prefix on every request.
- API internal GET `/internal/media/authorize` and `/internal/media/content` require a constant-time gateway-key check plus the capability. They are denied without the gateway credential even with a valid JWT. Public Nginx refuses `/internal/`. APIs and gateway have no host-published ports.
- The separate private gateway uses Nginx auth_request before proxy cache delivery. Auth results/errors are never cached. Cache only successful immutable objects by canonical path, never grant/user. No stale serving on authorization failure. Bound cache to 32 MiB and tmpfs to 64 MiB. Browser-facing responses always no-store; upstream immutable responses may be cached internally for ten minutes. GET/HEAD only, no public CORS.
- Origin reads use signed server-side S3 requests to the private bucket; at most two concurrent bounded reads (256 KiB playlists / 16 MiB segments), exact content length, bounded SDK timeouts. Originals have no delivery route. Missing object returns 404; storage failure/limit returns 503. No presigned download redirect.
- A grant is a transferable short-lived capability: logout does not revoke it before its 120-second expiry. Removing ready/playable status denies even a warm cache hit. Signing-key rotation revokes all existing grants; gateway keys and signing keys must be identical across APIs and distinct from each other.

## Evidence required

Unit tests cover signature tampering, expiry boundary/future expiry, purpose/path/attempt binding, traversal, duplicate/missing cookie, configuration and cookie flags. API tests cover Admin/Viewer/anonymous/CSRF and no-store/error behavior. Real disposable PostgreSQL/Redis/MinIO + two packaged APIs + actual Nginx prove master/variant/segment MISS→HIT, unsigned/forged/expired/cross-asset/cross-attempt denial on warm cache, ready revocation, private originals/direct origin, internal-route denial and auth-service outage fail-closed. Saved Postman requests remain in Git and execute against the disposable runtime. CI runs the integration gate and preserves evidence. Tests do not establish live R2, HTTPS, browser playback, load capacity or full platform acceptance.

## Primary references checked 2026-12-06

- https://nginx.org/en/docs/http/ngx_http_auth_request_module.html
- https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_cache
- https://developers.cloudflare.com/r2/api/s3/presigned-urls/ (S3 presigned URLs are not the custom-domain delivery mechanism).
