# Catalog API CPU quota diagnosis - 2026-12-11

**Result: doubling API quota improved the observed latency and lower-concurrency
control, but did not meet burst, one-fill or latency acceptance.** Both two-CPU
bursts still returned 860–955 HTTP 503s per 1,000 requests. CPU quota alone is not
a demonstrated fix. Application code and production resource settings are unchanged.

Follow-up: [bounded failure classification](catalog-failure-2026-12-11.md) now
measures the Redis causes and admission stages left unresolved here.

This continues the [generator placement diagnosis](catalog-transport-2026-12-11.md).
That experiment delivered every Docker-network request to the proxy but returned
945–954 safe 503s per 1,000-attempt burst with one CPU per API. API throttling and
Redis error-path counters motivated a controlled quota experiment.

## Method

```powershell
python tests/performance/catalog_load.py --skip-build --compare-api-cpu
```

Run `20261211-130434-a94e91` uses one owned Compose project with the same executable
JAR (application source `97ba0e7`, SHA-256
`d9cb157dbcefda372015df0a7ef947cc41c75aaad3721da649f2859d6dc1c32d`). After warm-up
and a 20-request wiring check, a Docker-network Java generator sends four cold
movie-page bursts: 1,000 attempts/concurrency 1,000 at 1/2/2/1 CPUs per API. The
same live JVMs serve every burst; Redis is flushed before each. Two primed controls
then send 1,000 attempts/concurrency 50 at one and two CPUs per API. Prefetching
outside measurement primes the key before each control. No Catalog writes occur.

Only the two APIs' live CPU quotas change. The harness verifies matching Compose
project/service labels before updating explicit container IDs, then compares
Docker `NanoCpus` against effective cgroup `cpu.max` and verifies IDs/start times
did not change. Every scenario records this state before measurement. The Compose
manifest records initial quota; the scenario state records actual quota.

API heaps/memory remain 512 MiB/768 MiB each; PostgreSQL one CPU/512 MiB;
Redis 0.25 CPU/128 MiB; proxy 0.25 CPU/64 MiB with backlog 4,096. Generator:
Temurin Linux Java 21, 256 MiB heap/512 MiB container with no CPU quota. All
services use the same images/containers during the comparison. Application
timeouts, connection pools, cache coordination and authoritative revision checks
are unchanged. The JVMs start under one CPU and are not restarted or explicitly
retuned after the quota increases. Startup-derived pool sizing is not separately
tested.

The synthetic dataset remains 1,000 movies (800 published), 50 genres and 1,000
memberships. Page limit is 20. No worker, provider traffic or user data. Windows
host has 12 logical CPUs; Docker Desktop 29.6.1 has 3,941,212,160 bytes allocated.
This remains same-host generation, not an external test or the proposed production
host. Moving from one to two CPUs per API raises combined API quota from two to
four CPUs and can shift contention with dependencies/generator.

Validation and timing follow the preceding report: ready/go start, exact attempt
accounting, no explicit client or proxy upstream retries, body hashes and safe
cache/request-ID headers, reconciled proxy IDs, separate successful/all-attempt
latency and payload/revision/total SQL. Cgroup snapshots include observer overhead;
memory peaks are lifetime peaks. Cache error/rejection counters can overlap.

## Results

Each row contains exactly 1,000 attempts delivered to the proxy and both APIs.
There were no transport failures or malformed responses. All received 200/503
responses passed body/hash, cache-header and request-ID validation. The
[machine-readable report](catalog-api-cpu-2026-12-11.json) preserves measurement,
quota/identity, cache/SQL and resource evidence for every row.

| Scenario, in order | CPUs per API | Concurrency | HTTP 200 | HTTP 503 | Fills | Payload SQL | Revision SQL | Client p95, seconds |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| cpu1-before, cold | 1 | 1000 | 169 | 831 | 161 | 312 | 1055 | 15.065 |
| cpu2-first, cold | 2 | 1000 | 140 | 860 | 115 | 230 | 807 | 5.122 |
| cpu2-repeat, cold | 2 | 1000 | 45 | 955 | 91 | 182 | 1328 | 9.404 |
| cpu1-after, cold | 1 | 1000 | 179 | 821 | 58 | 115 | 857 | 10.739 |
| cpu1-control, primed | 1 | 50 | 916 | 84 | 129 | 255 | 2048 | 2.309 |
| cpu2-control, primed | 2 | 50 | 969 | 31 | 56 | 112 | 2018 | 1.264 |

The 20-request Docker wiring check returned 20 valid successes, one fill, two
payload SQL calls and 43 revision SQL calls; p95 was 417.82 ms. Warm-up recorded
four successful reads and no 503s. All six scenario snapshots have the same two
container IDs/start times, with `cpu.max` verified as `100000 100000` or
`200000 100000` according to quota. Service logs contain one application startup
per API. CPU state is captured before each scenario, not continuously; this is a
limit of the evidence, rather than a continuous no-restart guarantee.

Two CPUs shortened observed cold-burst p95 relative to both one-CPU samples, but
returned fewer successful responses. A lower error-inclusive p95 does not imply
better availability. Successful-response p95 remained 5.517 and 7.860 seconds
at two CPUs. The concurrency-50 comparison improved from 916 to 969 successes,
2.309 to 1.264 seconds all-attempt p95 and 129 to 56 fills, but still had 31 errors
and missed the 100 ms target. It was measured once per quota in sequential order;
do not present this as a statistically isolated capacity gain.

Redis error-path events were 456 / 301 / 370 / 185 / 156 / 63 in table order;
admission rejections were 802 / 860 / 833 / 820 / 81 / 31. These event counts can
overlap and are not distinct failed requests. Redis failures remain at two CPUs;
the existing counter does not identify timeout, connection failure, server error
or another client exception. Later one-CPU cold fill/error counts also differ
from the initial one-CPU sample, exposing sequential-run/warm-up variability.
Do not attribute every counter change to CPU quota.

Fills count started supplier calls, including failures. Each movie supplier
normally executes a page statement and a genre-hydration statement. PostgreSQL
statistics record successful executions and can omit failed/canceled statements.
Total recorded statements, including transaction/other work, were
1,551 / 1,152 / 1,601 / 1,031 / 2,435 / 2,186. Neither one fill nor one total SQL
statement was achieved. The roughly 2,000 revision calls in each control remain
separate from payload SQL and are not evidence that revision checks may be removed.

## Resource interpretation and next step

For the first one-CPU burst, API 1 was throttled in 173/212 cgroup periods and
API 2 in 138/202. At two CPUs these became 51/104 and 63/102, then 73/143 and
69/139 on repeat. Returning to one CPU produced 121/155 and 119/158. Quota pressure
was reduced but remained present at two CPUs; this does not rule out CPU as a
contributor. Redis had at most one throttled period in each cold burst and
PostgreSQL at most two. The two-CPU control recorded 9/129 PostgreSQL throttled
periods; higher API quota can move contention to dependencies. No cgroup OOM or
OOM kill occurred. The generator has no CPU quota; resource windows include
observer work and throttled microseconds are not a simple wall-time fraction.

The next useful experiment is to classify bounded Redis failure causes and
admission stages, then reproduce with the Docker generator. Distinguish revision
admission, payload admission, deadline expiration and Redis timeout/connection/
other failures without logging payloads, keys or secrets. A JVM profile is an
alternative if counters are insufficient. Keep quotas fixed for that comparison;
do not continue raising CPU, Redis allocation or timeouts without new evidence.
Preserve immediate unpublish/revision safety and require functional/concurrency
verification before any behavior change. This report leaves performance acceptance
open and makes no production sizing recommendation.

## Verification

The run completed all 6,000 measured attempts plus 20 wiring requests, returned
exit 0 for complete measurement, and retained `stampede_target_passed=false`.
The quota/ownership lifecycle check failed before the new harness methods existed,
then all ten harness tests passed with `CATALOG_DOCKER_TESTS=1`, using real owned
Docker containers for in-place quota checks. The test confirms CPU changes do not
change IDs and rejects a mismatched project before mutation. Java compilation
completed in the runner. The application JAR hash is unchanged; no backend suite
rerun is claimed for this test-tool-only change.

Raw CSVs, SQL, metric/resource snapshots, runtime/image metadata, service/proxy
logs and cleanup log remain under `.artifacts/catalog-load/20261211-130434-a94e91/`.
Independent read-only review covers the harness and published interpretation.
Owned project `catalog-load-a7611704ba` has no remaining containers or network.
No production services, API behavior, push, deployment or publication were changed.
