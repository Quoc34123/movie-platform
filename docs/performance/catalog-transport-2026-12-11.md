# Catalog generator placement diagnosis - 2026-12-11

**Result: Docker-network generation removed transport losses in both observed
bursts, but API stampede and latency acceptance still failed.** Host bursts before
and after lost 484 and 539 connections respectively. Application behavior is
unchanged.

Follow-up: the [live API CPU quota diagnosis](catalog-api-cpu-2026-12-11.md)
keeps Docker-network generation and varies only API quota. It preserves this
report's separation of transport delivery and application acceptance.

This follows the [failed Catalog load measurement](catalog-load-2026-12-11.md).
The hypothesis is that high-concurrency transport loss depends on the host-to-
Docker placement boundary, separately from API overload. This experiment changes
generator placement and records the resulting JVM/OS differences; it does not
isolate port forwarding alone.

## Method

Reproduce from the repository root:

```powershell
python -m unittest discover -s tests/performance -p 'test_*.py'
python tests/performance/catalog_load.py --skip-build --compare-generators
```

Run `20261211-125036-be31e0` uses one owned Compose project. After warm-up and a
20-request host wiring check, the same two APIs serve four cold movie-page bursts
in host/Docker/Docker/host order. Each sends exactly 1,000 attempts at concurrency
1,000 with no explicit retries; Redis is flushed before each burst. A final
primed Docker control sends 1,000 attempts at concurrency 50. Response body hashes,
cache headers and request IDs are validated, and received HTTP responses are
reconciled with proxy logs. Transport failures remain in latency/error totals.

The existing application JAR is reused unchanged, SHA-256
`d9cb157dbcefda372015df0a7ef947cc41c75aaad3721da649f2859d6dc1c32d` (application
source `97ba0e7`). Service settings remain the preceding report's values: each API
one CPU/768 MiB with 512 MiB heap; PostgreSQL one CPU/512 MiB; Redis 0.25 CPU/128 MiB;
Nginx 0.25 CPU/64 MiB, backlog 4,096 and two workers. Dataset: 1,000 movies,
800 published, 50 genres and 1,000 memberships. Pages contain 20 items. No worker,
provider traffic, user data or application changes are involved.

Host: Windows 11, Oracle Java 21.0.10, 12 logical CPUs. Docker: Desktop 29.6.1,
3,941,220,352 bytes allocated. The container generator runs Temurin 21.0.12.1,
Linux, 256 MiB Java heap, 512 MiB container limit and no CPU quota. The host
generator also has a 256 MiB heap. A sleeping generator container exists during
the host bursts, then executes the same compiled Java class over internal
`http://proxy:8080` during Docker bursts. Host bursts use the proxy's loopback
published port. Both generators share the physical machine; Docker generation
competes within Docker's memory/CPU allocation.

This controls the service configuration and dataset, but JVM patch/vendor, OS,
scheduling and network path change together. Paired ordering helps expose a pure
warm-up effect; it does not establish causal isolation of forwarding, sustained
production capacity, or behavior from an external generator.

An earlier attempt, `20261211-124950-5026aa`, stopped before workload setup because
Docker Hub's anonymous-token request timed out during TLS. It is not a load result.
Its cleanup log and the complete run's raw evidence remain under the corresponding
ignored `.artifacts/catalog-load/` directories.

## Results

All rows contain 1,000 client attempts. Every received 200/503 response passed the
body and header assertions; no malformed responses were observed. Both API
processes received traffic in every row. The wiring check returned 20 valid
successes, one fill, two payload SQL calls and 42 revision SQL calls (p95 166 ms).
The [machine-readable report](catalog-transport-2026-12-11.json) preserves the
status distribution, latency, cache/SQL counters, failure details and resource
deltas.

| Scenario, in order | Concurrency | Proxy received | HTTP 200 | HTTP 503 | Transport errors | Fills | Payload SQL | Revision SQL | Client p95, seconds |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| host-before, cold | 1000 | 516 | 192 | 324 | 484 | 116 | 226 | 714 | 11.314 |
| docker-first, cold | 1000 | 1000 | 46 | 954 | 0 | 148 | 294 | 747 | 13.450 |
| docker-repeat, cold | 1000 | 1000 | 55 | 945 | 0 | 112 | 221 | 857 | 13.469 |
| host-after, cold | 1000 | 461 | 32 | 429 | 539 | 77 | 153 | 766 | 8.872 |
| docker-control, primed | 50 | 1000 | 972 | 28 | 0 | 159 | 317 | 2158 | 2.696 |

The host failures all report `ConnectException/ConnectException Connection
refused: getsockopt`; their request IDs are absent from proxy logs. Neither
Docker burst has transport failures or missing proxy requests. Restoring host
placement restores connection loss after the Docker runs, so a pure initial JVM
warm-up explanation does not fit these observations. The combined generator
placement/runtime boundary is implicated; Windows TCP versus Docker forwarding
versus JVM implementation has not been isolated further.

Better transport delivery sends more work to the APIs. It does not mean better
application success: Docker bursts returned 95.4% and 94.5% HTTP 503s. These are
validated service-unavailable responses, not transport errors. Cache counters
recorded 942/893 admission rejections and 436/313 Redis error-path events across
the two Docker bursts. Those counters can overlap and are not separate request
totals. Redis error-path events do not prove server downtime or identify the
underlying client exception. No one-fill or 100 ms p95 target passed.

The primed control also failed acceptance: 28 HTTP 503s, 159 started fills and
2,158 recorded revision queries. It is primed at start, not a promise of zero
subsequent invalidation/error fallback. Fill counters count started suppliers,
including failed loads. A movie fill has two payload statements; PostgreSQL
statistics can omit failed/canceled executions. Total recorded SQL calls were
1,078 / 1,190 / 1,192 / 996 / 2,635 in table order, including transaction/other
work. One fill is not equivalent to one total SQL query.

## Resources and next diagnostic

During `docker-first`, API 1 was throttled in 186/232 cgroup periods and API 2 in
174/224; Redis was throttled in 1/221 and PostgreSQL in 3/181. During the repeat,
APIs were throttled in 154/200 and 135/194 periods; Redis and PostgreSQL had zero
throttled periods. No cgroup OOM or OOM kill was observed in any row. The generator
has no CPU quota and recorded no throttling. Sampling windows include observer
calls; memory peaks cover container lifetime. The throttled microsecond counter
must not be read as a simple fraction of elapsed wall time.

These observations support testing API CPU admission/scheduling and Redis-client
latency next, using Docker-network generation so transport loss no longer hides
the offered load. Capture bounded Redis failure categories or a JVM profile,
then change only one variable (for example the fixture API CPU quota) while
keeping timeouts, revision validation and workload fixed. Do not increase Redis
CPU or relax deadlines solely because `redis_unavailable` is high. Keep immediate
unpublish/revision safety. Any eventual production change needs separate
functional and concurrency verification.

## Verification and cleanup

The runner completed all 5,000 measured attempts plus the 20-request wiring
check; completion returned exit 0 while `stampede_target_passed` remained false.
Java compilation, nine lightweight tests and an additional real Docker lifecycle
test passed (ten tests with `CATALOG_DOCKER_TESTS=1`). An independent read-only
review checked routing, count integrity, comparison limits and owned cleanup.
Application source was unchanged, so the backend suite was not rerun for this
test-tool-only change.

The first teardown exposed a harness defect: Compose omitted the profiled
generator from `down` and left its network in use. A failing ownership check
detected it. Compose commands now explicitly include the `tools` profile, while
startup still names services explicitly. The owned generator and network were
removed using that corrected command; the real lifecycle regression check then
confirmed both disappear. The original `cleanup.log`, corrective
`cleanup-profile.log` and `generator-service.log` remain with the evidence. No
containers or networks from the completed project remain. No push, deployment or
remote publication occurred.
