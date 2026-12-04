# Foundation verification — 2026-12-04

Scope: architecture foundation only. No business authentication, payments, HLS edge, load benchmark or production deployment is claimed.

## Local results

- `backend/mvnw.cmd -B clean verify`: **13 tests, zero failures/errors/skips**, packaged successfully.
- Tests use real PostgreSQL 17 and Redis 7 containers, including rollback of business data plus enqueue, eight competing submitters/claimants, expired-lease recovery, stale-write rejection, final-attempt crash recovery, API polling exclusion and worker heartbeat beyond its original lease.
- `frontend`: `npm ci`, `npm run lint`, `npm run build` passed. Vite emitted a plugin timing advisory on this machine; build exit code was zero.
- Docker backend and frontend images built successfully; backend runs as a non-root user.
- `docker compose --env-file .env.example config --quiet`: passed.
- Full stack started in the isolated `movie-architecture-smoke` project, using alternative loopback ports and fresh project volumes. Both API readiness checks and the web proxy became healthy. Existing local containers and data were not changed.
- HTTP checks: frontend returned its HTML shell, both API replicas and the public proxy returned health `UP`, and `/actuator/health` through the public proxy returned **404**.
- Repeatable seed job: `foundation.noop | succeeded | attempts=1`.
- Missing production database configuration: backend startup failed instead of falling back to local credentials.
- `tests/resilience/Test-ProxyDns.ps1`: reproduced failure with static Nginx upstream addresses, then **passed** after enabling dynamic Docker DNS resolution. Both API addresses are forcibly changed; the Nginx process is not restarted.
- Independent code review: Nginx stale-address finding fixed and re-reviewed; no remaining Critical/Important findings reported.

## Operational observations

Cold API startup reached approximately 180 seconds while several build/test processes shared this machine; a subsequent startup was approximately 84 seconds. API health checks therefore allow a 180-second start period and CI waits up to 300 seconds. These are environment observations, not throughput or latency benchmarks.

CI runs frontend lint/build, backend verification, the proxy DNS regression and a full Compose smoke test with sample dispatch. Remote CI results are available on the pull request after the commit is pushed.

## Still to verify in later phases

The [architecture](foundation.md) defines required private-media authorization, Redis outage behavior, transaction ownership and performance scenarios. Their business implementations, external-provider effects, FFmpeg isolation/timeouts, security scans, monitoring, backup/restore and production behavior remain acceptance work for the development roadmap.
