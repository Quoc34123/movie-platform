# Private HLS delivery verification

## Scope and trust boundaries

This Phase 05 slice adds **Admin preview** through a private Nginx gateway. Viewer grants, Billing entitlements, playback sessions and the browser player are subsequent work. It does not establish live R2/Cloudflare, HTTPS, production throughput or an end-to-end viewer experience.

```mermaid
sequenceDiagram
    participant Admin
    participant Public as Public proxy
    participant API
    participant Edge as Private media gateway
    participant Cache as Private object cache
    participant S3 as Private MinIO
    Admin->>Public: POST preview (Admin JWT + CSRF)
    Public->>API: preview
    API-->>Admin: manifest path + scoped HttpOnly cookie (120s)
    Admin->>Public: GET playlist/segment + cookie
    Public->>Edge: media request
    Edge->>API: authorize gateway key + raw path + cookie
    API-->>Edge: signature/expiry + current ready prefix
    Edge->>Cache: only after authorization succeeds
    alt cache miss
        Edge->>API: private content (same checks)
        API->>S3: signed bounded object read
        API-->>Edge: immutable HLS bytes
        Edge->>Cache: cache successful object
    end
    Edge-->>Admin: HLS bytes, browser no-store
```

Only the public web proxy publishes a Media HTTP entry point. The two APIs and `media-edge` have no Compose host ports. Public `/internal/` requests return 404. Internal API routes independently require the gateway credential and a valid path-bound grant; a JWT alone is insufficient. Storage buckets/originals stay private. Never enable an anonymous bucket policy or public R2 custom domain to work around a delivery error.

The capability uses purpose-separated HMAC-SHA256, canonical asset/attempt UUIDs and absolute expiry. No grant is placed in a URL. The host-only cookie has Path equal to the immutable attempt prefix, HttpOnly, SameSite=Strict, Max-Age=120 and Secure by default. Local HTTP requires the explicitly configured insecure cookie mode from `.env.example`. Duplicate capability cookies, path aliases/encoding/query strings, originals and unrecognized output filenames are denied. An already-issued capability can be copied and remains valid until expiry; logout does not immediately revoke it. Revoking the asset's ready/playable state or rotating the signing key denies subsequent requests, including cache hits. Keep clocks synchronized across APIs.

## Local operation

1. Copy the updated `.env.example` settings into the local environment: `MOVIE_MEDIA_DELIVERY_SIGNING_KEY` and `MOVIE_MEDIA_EDGE_SECRET`. Existing environments without them fail closed for preview. Each must contain 32–128 URL-safe characters (`A-Z a-z 0-9 _ -`) and the two values must differ. Production needs independent randomly generated secrets, identical across the APIs; the gateway only receives its origin key, never the signing key.
2. Start the stack with `docker compose up -d --build --wait`. Keep the private bucket initialization from [upload verification](media-upload-verification.md). Upload/complete and wait until the asset is ready as described in [HLS verification](media-hls-verification.md).
3. Authenticate as a CLI-provisioned Admin and obtain fresh CSRF. POST `/api/v1/admin/media/assets/{id}/preview`, preserving cookies. The JSON gives `manifestUrl` and `expiresAt`. GET that same-origin URL with its cookie; relative variant/segment URLs inherit the scoped cookie. Reissue a preview when it expires. This is an API workflow; no Admin Upload/player UI is added here.
4. Use `X-Media-Cache` to inspect MISS/HIT without logging the cookie. Public responses always use `Cache-Control: no-store`. Do not configure a CDN to cache these browser responses independently of authorization.

The private gateway caches only successful immutable objects by canonical path for ten minutes. Authorization is never cached; failures cannot use stale cached bytes. Cache size is 32 MiB, with a 64 MiB tmpfs and 128 MiB container budget. Restarts discard cache safely. Cache misses pass through the API; at most two origin reads per API are admitted, limited to 256 KiB per playlist and 16 MiB per segment with bounded SDK timeouts. Public Media proxy connection/timeouts (502/504) normalize to 503 and no-store, including when the gateway itself is unavailable. These limits fit generated VOD HLS; production capacity is unmeasured. Originals have no delivery route. R2 migration still needs its private binding/origin topology and deployment verification.

## Reproduce

```powershell
docker build -t movie-platform-delivery-api:local backend
cd backend
$env:MOVIE_DELIVERY_E2E='true'
$env:MOVIE_DELIVERY_POSTMAN='true'
.\mvnw.cmd -B -DargLine=-Xmx384m -Dtest=MediaDeliveryEndToEndTests test
```

On Linux use `chmod +x mvnw` and `./mvnw`; export the same environment variables. The test starts and removes its own PostgreSQL, Redis, MinIO, two packaged APIs, gateway and public proxy. Its playlist/segment bytes are synthetic fixtures for access-control/cache tests, not FFmpeg output; actual decodability remains covered by the separate packaged-worker HLS test. The optional saved Postman run needs the installed CLI and supplies ephemeral Admin credentials only in runtime arguments; no credential file or cloud report is saved. All denial/outage tests run regardless of that option. CI enables both switches and preserves job output; contract lint is a separate check from runtime proof.

## Verification results

Verified locally on 2026-12-06:

| Gate | Result |
| --- | --- |
| Backend `clean verify`, 512 MiB test heap and context cache size two | 35 suites, 158 discovered cases; 149 executed, nine opt-in skipped; zero failures/errors |
| Dedicated packaged two-API/private-MinIO/Nginx E2E | One passed, including original deletion before cache HIT, complete playlist hierarchy, warm-cache credential/scope/ready denial, duplicate cookies and encoded/query/duplicate-separator paths |
| Real failure checks in that E2E | MinIO pause → 503 → recovery; both authorizers stopped → denied warm cache; gateway stopped → unavailable with no-store |
| Saved Postman through the disposable public proxy | Four requests/four assertions passed; no cloud report or exported credentials |
| Frontend | 17 tests, lint and production build passed |
| Existing proxy DNS recovery | Both API addresses changed; proxy recovered without restart |
| Configuration/contracts/security | OpenAPI syntax, saved request/environment lint, Compose validation and Gitleaks passed |
| Fresh whole-branch review | No Critical, Important or Minor findings |

RED→GREEN evidence: grant/storage contract tests failed before implementation. The real gateway exposed an implicit upstream Host (`media_api`) that Tomcat rejects with 400; explicit Host forwarding and an exact private-origin URI resolved delivery. A loaded Docker VM also produced proxy 504 during real storage pause; the Media-only public proxy normalization now maintains the 503 availability contract. The final runtime rerun passed all outage/recovery assertions. Signing-key isolation was checked in rendered Compose: only APIs receive it, API keys match and API/gateway ports are unpublished. A disposable Compose run confirmed that template substitution preserves Nginx variables and expands only the gateway key.

The nine ordinary-suite skips are seven native FFmpeg cases and the packaged-worker and delivery runtime gates. They are enabled separately in CI; the dedicated delivery gate above was also run locally. Full platform production/security/performance acceptance remains governed by the roadmap, not these counts.
