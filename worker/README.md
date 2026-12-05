# Background worker

The worker runs the same backend artifact with profiles `local,worker` (host) or `prod,worker` (container). It has no HTTP server. Do not copy domain models or repositories into this directory; owning modules implement `JobHandler` under their internal packages and call public facades for other modules.

Start the full local stack with `docker compose up -d --build --wait`. Seed a durable sample job with `docker compose --profile tools run --rm seed`. Inspect the `worker` service logs and `platform_jobs` for its completion.

The foundation processes one job at a time per worker process, with a separate heartbeat thread. Media transcoding now has its own bounded scheduler and durable claim tokens; email/TMDB jobs do not wait on that scheduler. It verifies the active asset attempt before publishing ready/playable state, uses unique private output prefixes and reclaims failed/crashed attempts. See [HLS configuration, resource limits and executed checks](../docs/architecture/media-hls-verification.md). Compose builds a dedicated non-root FFmpeg worker image with its own writable workspace volume.

See [architecture](../docs/architecture/foundation.md) and [ADR 0001](../docs/decisions/0001-modular-runtime-and-durable-jobs.md).

Media abandoned-upload cleanup runs only in the worker profile on its own single-thread scheduler. Each sweep claims bounded database work with a two-minute lease, deletes storage objects outside transactions, and retries failures after the lease. Pending uploads become abandoned after 24 hours; uploaded sources are retained. Abandoned tombstones are reconciled daily to catch uploads that finish after an earlier delete. This adds daily storage DELETE costs per abandoned asset. See [Media verification](../docs/architecture/media-upload-verification.md) for configuration, evidence and remaining transcoding work.
