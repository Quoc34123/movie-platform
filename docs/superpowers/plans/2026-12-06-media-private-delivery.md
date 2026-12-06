# Private Media Delivery Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline; one fresh whole-branch reviewer at the end. Existing user instructions authorize branch, implementation, push and PR without another permission round.

**Goal:** Authorized Admin HLS preview through a bounded private gateway, including warm-cache denial evidence.

**Architecture:** API issues path-scoped 120-second capabilities. Nginx authorizes every request against an internal API before serving its private object cache; bounded S3 reads fill cache misses.

**Tech Stack:** Java 21/Spring Boot, HMAC-SHA256, PostgreSQL, existing AWS S3 SDK/MinIO, Nginx auth_request, JUnit/Testcontainers, saved Postman v3 requests.

**Spec:** `docs/superpowers/specs/2026-12-06-media-private-delivery-design.md`

## Global constraints

Preserve module boundaries, existing upload/processing contracts and all current CI gates. No Viewer grant until Billing/Playback enforce its policy. No cloud publication or production credentials. Use the already isolated workspace on a new branch from develop. Keep a Windows-compatible execution ledger under ignored `.artifacts/media-private-delivery/progress.md`; use native Maven wrapper and resource-bounded sequential test runs. Cloud consumer discovery is unavailable in installed Postman CLI (no status command); existing local contracts remain authoritative.

## Task 1 — Capability and private origin contract

Files: new `MediaDeliveryGrants`, `MediaDelivery`, `MediaDeliveryController`, `MediaDeliveryStorage` and tests under Media internal; extend `MediaS3ObjectStore`; application/env/OpenAPI updates.

Produces: `preview(UUID)` → manifest URL, expiry, cookie; `authorize(edgeKey,path,cookie)` → canonical object key; `read(key)` → bounded bytes. Consumes `MediaLibrary.findPlayable(UUID)` and current immutable manifest prefix. Internal routes use `X-Media-Edge`, `X-Media-Path` and Cookie, never arbitrary user URL/object keys.

- [ ] Add OpenAPI preview contract before implementation.
- [ ] Write and run failing grants/path/cookie/API tests (expected missing implementation or denied preview).
- [ ] Implement strict capabilities, private endpoints and bounded S3 reads; run focused tests to green.
- [ ] Commit the independently tested API slice.

## Task 2 — Authorization before cache delivery

Files: `infrastructure/nginx/media-edge.conf.template`, existing public proxy config, Compose, `.env.example`, new `MediaDeliveryEndToEndTests`, saved Postman collection and CI.

Consumes Task 1's internal routes, cookie and generated path grammar. Produces private `media-edge:8080`, reached only through public `/media/` proxy. Template substitution must only expand `MOVIE_MEDIA_EDGE_SECRET`, preserving Nginx variables. API/gateway not published on host.

- [ ] Write real runtime E2E first; confirm failure without gateway configuration/implementation.
- [ ] Add auth_request/cache gateway, public proxy and Compose wiring.
- [ ] Run packaged two-API/MinIO/Nginx E2E: successful complete playlist hierarchy, warm-cache denial, revocation, internal/direct-origin denial and fail-closed outage. Run saved Postman checks in the disposable runtime.
- [ ] Add CI gate and commit.

## Task 3 — Verification and handoff

- [ ] Run full backend verify, frontend regression checks when public proxy/build is affected, proxy DNS test, contract/request lint and Compose validation. Record actual evidence and limitations; update roadmap only for proved behavior.
- [ ] Request one fresh whole-branch review; fix Important/Critical findings with regression tests first and rerun relevant suite.
- [ ] Commit evidence, push branch, create PR into develop with skill mattpocock-skills:pr; monitor GitHub checks and fix failures before reporting completion.

## Review Focus

Expired/forged credentials on warm cache; normalized path aliases/traversal and duplicate cookies; original/internal bypass; misconfigured/rotated secrets; ready revocation and auth/storage outages; bounded reads/cache resources; all APIs using identical signing configuration.
