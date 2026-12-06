# Architecture foundation

This implements the architecture accepted in the project review. It is a foundation, not a claim that Identity, Billing, Media or Playback is implemented.

## Runtime and deployment

The backend builds one Java 21 executable artifact. Run it as `local,api` or `local,worker` during host development; containers use `prod,api` and `prod,worker`. API and worker are separate processes sharing the same business implementation and PostgreSQL database. The worker is non-web and only the worker enables job polling. API processes never run jobs. Do not activate both runtime profiles.

```mermaid
flowchart LR
  Browser --> Nginx
  Nginx --> Static[React static files]
  Nginx --> API1[API 1]
  Nginx --> API2[API 2]
  API1 --> DB[(PostgreSQL)]
  API2 --> DB
  API1 --> Redis[(Redis)]
  API2 --> Redis
  Worker[Background worker] --> DB
  Worker --> Storage[MinIO local / R2 production]
```

The local Compose stack includes the frontend/proxy, two API instances, one worker, PostgreSQL 17, Redis 7, MinIO and Mailpit. Runtime containers have memory/CPU limits; transcoding is not implemented yet. A single host remains a single failure domain. Monitoring and an actual production rollout remain later work.

## Module rules

Seven business modules: `identity`, `billing`, `catalog`, `search`, `media`, `playback`, `activity`. Technical modules: `jobs` and `shared`. A module exposes only public types in its root package. Controllers, entities, repositories and implementations live under `internal`. No cross-module entity relationships, repository injection or SQL against another module's owned tables. Refer to foreign aggregates by UUID. `shared` contains technical configuration only, never business entities or use cases.

Spring Modulith verification rejects cycles and access to internal types. Explicit allowed dependencies are the initial policy, not proof of business implementation. Architecture tests assert that all seven declared modules are detected. New use cases must add behavioral tests as they are implemented.

## Transaction and job ownership

An application use case opens a transaction, writes its owned data and calls `JobQueue.enqueue`. Enqueue requires an existing transaction; rollback removes both changes. The jobs table itself is the durable dispatch record, so a separate outbox table is not required for this implementation. Business modules depend only on the queue's public request/interface types.

Workers claim jobs using short PostgreSQL transactions with `FOR UPDATE SKIP LOCKED`, a finite lease, an incremented attempt count and a unique claim token. Work runs outside the claim transaction. Heartbeats extend active leases. Completion/failure is conditional on a current, unexpired claim. Expired jobs may be reclaimed; exhausted jobs become failed. Delivery is **at least once**, not exactly once. Handlers must make external effects idempotent, using the job ID and, where appropriate, a provider idempotency key. Claim fencing protects queue state; handlers must also fence business/output publication where stale work could overwrite newer output.

The initial handler `foundation.noop` proves dispatch without inventing business behavior. Payloads are JSON and must not contain credentials or raw email/access/refresh tokens. Persist references and fetch sensitive data through the owning module. Payloads are not logged. Identity email, Catalog refresh, Media processing/cleanup and sandbox Billing handlers now reuse this queue; see [Billing implementation and verification limits](billing-sandbox-verification.md).

For atomic operations across modules, call public facades within one local database transaction. Catalog/Search projection changes and Media/Catalog publication must not use an asynchronous or AFTER_COMMIT listener while claiming immediate consistency. Remote provider calls and account deletion require durable workflows with retry, not a database transaction held across network calls.

## Private media access decision

Admin upload and viewer playback are distinct flows. Premium originals, all playlists and all segments remain private. Before the Media phase is accepted, implement and test edge authorization before cache delivery; deny direct origin bypass, unsigned requests and expired grants. R2 S3 presigned URLs do not work with custom domains. A private R2 binding behind an authorization-capable edge is the proposed playback approach; provider limits and cost must be verified before deployment. This edge and HLS processing are **not implemented** in this foundation. AES-128 is optional and does not replace access control.

Reference: https://developers.cloudflare.com/r2/api/s3/presigned-urls/

Current implementation: [private Admin HLS delivery](media-private-delivery-verification.md) verifies a local Nginx authorization gateway before cache delivery with two APIs and private MinIO. Originals have no delivery route. Viewer entitlements and the proposed Cloudflare/R2 deployment still require their later phases; the foundation paragraph above records the original decision.

## Redis failure policy

Catalog cache may fall back to PostgreSQL with bounded concurrency. PostgreSQL remains authoritative for entitlements. On Redis failure, do not grant new playback sessions without enforcing the device limit; existing signed grants remain valid only until their defined expiry. A future progress buffer must declare an RPO under database/Redis outages; a 30-second flush target alone is not a hard loss bound. Do not put unflushed progress or session enforcement keys under an evictable cache policy. The foundation uses `noeviction`; separate Redis instances/policies should be introduced before mixed cache and durable-buffer workloads.

## Evidence and remaining acceptance work

- Architecture: module discovery and dependency verification in CI.
- Jobs: real PostgreSQL tests for transaction rollback, deduplication, competing claims, lease recovery, stale completion and bounded retry.
- Runtime: web API has no polling bean; worker has no web server and does process queued work.
- Local deployment: isolated Compose smoke test, health checks and a repeatable sample-job seed.
- Still required by the wider plan: domain features, media edge proof, security scanning, monitoring, production secrets/TLS/deployment, backups and measured load results.

Performance reports must define endpoint, dataset, duration, concurrency, error rate, cache key distribution, worker activity and host limits. The 1,000-request stampede test is for the same cold key across both API processes. Targets in the development plan remain targets until measured.
