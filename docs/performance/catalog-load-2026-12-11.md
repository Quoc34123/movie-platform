# Catalog load measurement - 2026-12-11

**Result: measurement completed; the 1,000-request stampede and latency targets did not pass.** No application code or timeout/concurrency settings were changed. This is evidence against acceptance, not a green performance result.

Follow-up: the [paired generator placement diagnosis](catalog-transport-2026-12-11.md)
tests the unresolved host/Docker transport boundary while preserving these service
settings. The results below remain the original measurement.

## Environment and reproducibility

- Application source: `97ba0e7`; executable JAR SHA-256: `d9cb157dbcefda372015df0a7ef947cc41c75aaad3721da649f2859d6dc1c32d`.
- Run: `20261211-123229-cc5187`; Docker Desktop 29.6.1, Linux amd64 containers, 12 logical host CPUs and 3,941,220,352 bytes allocated to Docker (about 3.67 GiB). This is not the proposed four-CPU/eight-GiB production host.
- Two separate JVM containers, each one CPU, 512 MiB heap and 768 MiB memory limit; PostgreSQL one CPU/512 MiB; Redis 0.25 CPU/128 MiB; Nginx 0.25 CPU/64 MiB. No worker, provider calls or user data.
- Host Java 21 generator, 256 MiB heap, HTTP/1.1, no explicit retries. The generator and services share the physical machine and the Windows-to-Docker published-port path. These numbers do not establish external-generator production capacity.
- Fixed synthetic dataset: 1,000 movies, 800 published, 50 genres, 1,000 memberships. Pages contain 20 items plus a cursor; draft filtering and fixture counts were checked. No catalog writes during measurement.
- Both APIs were warmed outside the measurement window. Warm-up observed four successful fixture reads and one 503; the latter remains in `warmup.json`. The first attempt without warm-up had already stopped on a first-read 503 before sending any load.
- Dedicated noncaching Nginx proxy, upstream retries disabled, two workers with 4,096 connections each and listen backlog 4,096. The production proxy configuration was not changed or benchmarked here.

Reproduce with `python tests/performance/catalog_load.py` from the repo root. See the [runner guide](../../tests/performance/README.md) for prerequisites, optional strict exit status and artifact layout. The first invocation built the JAR; subsequent diagnostic invocations reused the identical recorded hash. The [machine-readable report](catalog-load-2026-12-11.json) preserves counters and latency details.

## Results

Each row has exactly 1,000 generated attempts. "Proxy received" counts unique request IDs actually observed at Nginx; attempts that failed to connect are not represented as API requests. 503 percentages use 1,000 attempts as denominator. All received 200/503 bodies and cache/request-ID headers passed validation; no malformed responses were observed.

| Scenario | Concurrency cap | Proxy received | HTTP 200 | HTTP 503 | Transport errors | Payload fills | Payload SQL | Revision SQL | Client p95, seconds |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| movies-cold | 1000 | 517 | 166 | 351 | 483 | 167 | 325 | 787 | 13.699 |
| movies-warm | 1000 | 413 | 107 | 306 | 587 | 130 | 251 | 554 | 9.262 |
| genres-cold | 1000 | 578 | 50 | 528 | 422 | 90 | 90 | 637 | 8.889 |
| movies-control | 50 | 1000 | 987 | 13 | 0 | 285 | 569 | 2283 | 3.196 |

The 20-request wiring run reached both APIs, returned 20 valid successes, performed one payload fill/two payload SQL calls and 42 revision queries; client p95 was 211.65 ms. Under the 1,000-concurrency cold movie burst, only 517 requests reached the proxy (259/258 split across the two backend addresses). The concurrency-50 control delivered all 1,000 requests through both APIs (499/501 split), but still returned thirteen 503s and performed 285 payload fills.

Cold movies had 35.1% HTTP 503 and 48.3% connection failure rates per generated attempt; total unsuccessful attempts were 83.4%. The 167 fills are not evidence of successful stampede suppression. Cache metrics recorded 282 Redis error-path events and 332 admission rejections for that scenario. Redis error-path events count caught Redis access failures, not proven Redis-server downtime.

All transport failures were Java `ConnectException`. A previous complete run with the platform-default proxy backlog received only 519 of 1,000 cold movie attempts (217 successes, 302 HTTP 503, 481 connection failures). Increasing the fixture backlog did not remove connection loss. This does not establish that Nginx backlog caused the losses; Docker Desktop forwarding and the generator/host path remain unresolved constraints. Do not present the high-concurrency rows as 1,000 requests successfully admitted to the APIs.

## Latency and SQL interpretation

The client timer covers each active HTTP attempt through its response/failure; it includes connection and network waiting. The wall timer covers the entire finite workload. JSON `rps` is generated attempts per wall second; separate proxy-observed and validated-success rates are supplied and are lower when attempts fail. At concurrency 50, queued generator tasks enter the active timer only after receiving a permit. At concurrency 1,000 all tasks are prepared before the start gate, but real dispatch still spans scheduler/network time, recorded per row. Thus the configured concurrency is a cap, not a claim of 1,000 perfectly simultaneous arrivals.

The ready/go handshake excludes generator startup, health warm-up, metric snapshots and SQL-stat reset from the timed burst. Client p95 uses nearest rank over all attempts, including errors. Successful-response p95 is separate in JSON: cold movies 14.648 seconds versus all-attempt p95 13.699 seconds. Proxy p95 for cold movies was 13.041 seconds over the 517 observed requests; it omits attempts that never arrived. These are not interchangeable denominators.

A movie-page fill executes a page query and genre hydration; a genre-page fill executes one page query. Cache `load` counts started supplier invocations, including failures. PostgreSQL counters cover recorded successful statement executions; canceled/failed executions need not be included, so they are not a count of all SQL attempts. Revision, payload, transaction/other and total tracked statement counts remain separate in JSON. The observer's own pg_stat_statements queries are excluded. This behavior follows the [PostgreSQL 17 pg_stat_statements documentation](https://www.postgresql.org/docs/17/pgstatstatements.html).

The cold movie window recorded 787 revision calls, 325 payload calls and 190 other/transaction statement calls: 1,302 recorded statement calls total. Neither one fill nor one total database query was achieved. Immediate revision validation still performs SQL on cache hits.

## Resource observations and follow-up

During the cold movie observation window, API 1 was throttled in 165 of 268 cgroup periods; API 2 in 106 of 270. PostgreSQL recorded 5/192 throttled periods, Redis 2/282 and the proxy 31/147. No cgroup OOM kill was observed. Cgroup sampling also includes observation overhead; memory peaks cover container lifetime. These data show API CPU throttling, but do not prove a single root cause for every Redis error or connection failure.

Prioritize a diagnostic run from a generator that bypasses the Windows published-port bottleneck, then isolate API CPU starvation/Redis-client latency and revision-query pressure. Preserve immediate unpublish/revision safety if changing cache invalidation. Redis error paths amplify database work through bounded fallback; increasing Redis CPU alone is not justified by this run's low Redis throttling count.

The proxy backlog diagnostic follows [Nginx's listen documentation](https://nginx.org/en/docs/http/ngx_http_core_module.html#listen), which documents a default of 511 on Linux. The diagnostic changed only the test fixture and is not a controlled proof of causality.

The roadmap acceptance stays open: 1,000 healthy same-key arrivals across both APIs with the required success/load guarantees, representative sustained traffic, the homepage latency/cache-hit target and external-generator evidence are still unmet. Live TMDB acceptance is outside this measurement.

## Verification and retained evidence

Seven measurement unit tests cover percentiles/error rates, complete attempt accounting, response/proxy reconciliation including transport failures, hidden retries, strict verdicts and SQL classification. Java compilation and real finite-generator execution passed. The full backend suite was not rerun because application code is unchanged; the JAR was freshly packaged before measurement.

Read-only review found total-SQL undercounting and loss of completed transport-failure results; regression checks failed before both fixes and passed afterward. It also found an interrupted-acquire permit-release issue and missing fixture-content checks; both were corrected. Final runs retain failed target verdicts.

Raw evidence is retained locally under `.artifacts/catalog-load/20261211-123229-cc5187/`: complete CSVs, SQL fingerprints, per-API metric deltas, cgroup snapshots, proxy/service logs, image/container identities, JAR hash, manifests and cleanup log. The earlier stopped warm-up attempt and default-backlog diagnostic remain in sibling run directories. Only the uniquely owned Compose projects were removed; no shared services or source files were deleted. No remote CI run or cloud publication is claimed.
