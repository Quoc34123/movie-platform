# Catalog failure classification - 2026-12-11

**Result: revision admission accounts for 2,479 of the 2,580 HTTP 503 responses;
all 882 recorded Redis access failures are client-side timeout exceptions.**
All 4,000 measured attempts reached the proxy. Burst/one-fill/latency acceptance
still failed; this is a diagnostic result, not a performance fix.

This continues the [CPU quota diagnosis](catalog-api-cpu-2026-12-11.md), which
showed that doubling CPU alone did not resolve safe 503s or repeated fills.
This step adds observability, without changing cache behavior or resource limits.

## Method and scope

```powershell
cd backend
.\mvnw.cmd -B verify
cd ..
python tests/performance/catalog_load.py --skip-build --generator docker
```

Run `20261211-143116-7ce5e0`, owned project `catalog-load-f80902c69b`, uses the
newly verified diagnostic JAR, SHA-256
`0cd5b9500bdf8fbc0a2bdfb15e3caa2450d4f5c629da753dc20efff6c353db6a`.
It is built from `de3084b` plus the instrumentation changes accompanying this
report. This differs from the older benchmark JAR; observed performance differences
are not a controlled before/after speedup. Source fingerprints are retained with
the evidence.

After fixture warm-up and a 20-request wiring check, the existing runner sends
four 1,000-attempt workloads: cold movies, primed movies, cold genres at concurrency
1,000, then primed movies at concurrency 50. The generator stays within the
Docker network. Both APIs retain one CPU/768 MiB with 512 MiB heap; PostgreSQL
one CPU/512 MiB; Redis 0.25 CPU/128 MiB; Nginx 0.25 CPU/64 MiB. The generator has
a 256 MiB heap, 512 MiB memory limit and no CPU quota. Dataset remains 1,000 movies
(800 published), 50 genres, 1,000 memberships; public pages have limit 20.
No worker, external provider, user data or Catalog writes are involved.

No change to permits, admission/deadline budgets, Redis timeout, lease ownership,
TTL, transaction settings or authoritative revision checks. The new counter is
`movie_catalog_cache_failure_total{stage,cause}`. Both labels come from fixed enums;
no messages, keys, SQL or payloads are recorded. The existing cache events retain
their meaning. Read/acquire/publish Redis failures still increment the old
`redis_unavailable` counter; newly observed release failures do not. Counters can
overlap within one HTTP request and are not unique failed-request counts.
See [stage/cause definitions](../architecture/catalog-resilience-verification.md).

The runner retains exact client rows, proxy reconciliation, SQL fingerprints,
per-API cache/failure deltas, cgroup snapshots, actual CPU quota/identity snapshots,
JAR/runtime/image metadata and service logs. Redis `INFO all` is captured before
and after each burst, outside client timing. No server statistics reset or Redis
configuration change is performed. Server command latency percentiles therefore
cover history since server start, not an isolated burst. Counter differences
include observer calls and late command completion around snapshot boundaries.

Redis defines commandstats `usec` as command CPU time and `usec_per_call` as its
per-execution average. Its latency statistics are server command distributions;
neither is the client's end-to-end request latency. See the primary
[Redis INFO documentation](https://redis.io/docs/latest/commands/info/).

## Measured results

Every row contains 1,000 client attempts and 1,000 unique proxy observations through
both APIs, with zero transport errors or malformed responses. All received 200/503
responses passed body/hash, request-ID and cache-header checks. The wiring run
returned 20 valid successes, one fill, two payload SQL calls and 42 revision SQL
calls, p95 117.20 ms. The [machine-readable report](catalog-failure-2026-12-11.json)
preserves all measurements, stage/cause counts, quota/resource evidence and selected
Redis server statistics.

| Scenario | Concurrency | HTTP 200 | HTTP 503 | Revision admission: capacity | Payload admission: capacity | Payload database: timeout | Redis timeout events | Fills | Client p95, seconds |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| movies-cold | 1000 | 177 | 823 | 775 | 47 | 1 | 344 | 155 | 8.047 |
| movies-warm | 1000 | 151 | 849 | 823 | 26 | 0 | 261 | 94 | 7.266 |
| genres-cold | 1000 | 95 | 905 | 878 | 27 | 0 | 270 | 92 | 6.336 |
| movies-control | 50 | 997 | 3 | 3 | 0 | 0 | 7 | 7 | 0.790 |

For each scenario, the sum of terminal admission/database/wait/fallback failure
events exactly equals its HTTP 503 count. No other terminal failure stage had a
positive delta in this run. Revision admission explains about 96.1% of all 503s;
this identifies the observed rejection point, not every underlying cause of its
contention. The metrics do not distinguish initial revision reads from subsequent
validation reads.

Redis timeouts break down as follows:

| Scenario | Read | Acquire | Publish | Release | Other Redis causes |
|---|---:|---:|---:|---:|---:|
| movies-cold | 340 | 4 | 0 | 0 | 0 |
| movies-warm | 261 | 0 | 0 | 0 | 0 |
| genres-cold | 238 | 31 | 1 | 0 | 0 |
| movies-control | 7 | 0 | 0 | 0 | 0 |

Detailed read/acquire/publish deltas exactly reconcile with legacy
`redis_unavailable` in every row. A Redis timeout can fall back successfully or
later end in admission failure; it must not be added to HTTP 503 counts. No
connection/command/other Redis failure category was observed. Unknown types would
still be classified `other`, and nested known types are examined only to a bounded
depth. Release failures are covered by regression tests, not demonstrated under
this workload.

Recorded payload/revision/total SQL calls were respectively 309/928/1,409,
188/713/995, 92/691/875 and 14/2,001/2,022 in table order. Fills count started
suppliers, including failures. A movie supplier normally executes two payload
statements; a genre supplier one. PostgreSQL statistics may omit failed/canceled
executions. Do not equate supplier counts with total SQL, or the primed control
with zero subsequent fallback.

## Redis server evidence and interpretation

Redis snapshots show no increase in error replies, rejected connections or
evicted keys in any of the four windows. GET command calls were 445 / 361 / 458 /
997, with server-reported CPU averages of 22.80 / 25.16 / 24.22 / 24.86 microseconds
per execution, derived from counter differences. GET failed/rejected command
counts did not increase. The after-snapshot cumulative GET p99 values were
196.607 / 173.055 / 168.959 / 161.791 microseconds, and cumulative p99.9 stayed
at or below 1,843.199 microseconds. These values describe executed commands and
server history; they omit client queueing, transport and time before execution.

Together with the client timeout categories, this does not support treating the
Redis errors as proven server downtime or slow command execution. It motivates
investigating queueing/scheduling and client completion, while recognizing that
server queueing/host scheduling are not excluded by these statistics. No exact
one-to-one correspondence between timed-out client commands and server execution
rows is claimed. INFO sampling is outside the HTTP timer and slightly extends
resource/counter observation windows.

The next design step is to reduce repeated work around authoritative revision
validation and concurrent same-key reads, then test whether this reduces revision
admission contention and Redis timeout/fallback amplification. Preserve immediate
unpublish behavior: do not replace PostgreSQL validation with a stale TTL, remove
the admission bounds, or increase timeout/CPU values merely to change verdicts.
Any coalescing/batching design must prove the shared revision observation is
valid for each participating read and retain stale-owner/revision-race tests.
If that cannot be established, collect a JVM/client profile before changing cache
behavior. No such behavior change is part of this diagnostic commit.

## Verification

Initial metric regression run: 19 cache tests, four failures for missing new
counters, zero errors. After instrumentation, all 19 passed. Independent review
identified inconsistent classification of JDBC connection acquisition through a
transaction wrapper. A new lightweight test reproduced that failure before the
fix; standard JDBC connection exceptions are now recognized, with nested timeout
precedence preserved. Original exception identity and skipped supplier execution
are asserted. A preliminary full verification was interrupted to incorporate that
review fix and is not claimed as passing.

Final full `mvnw.cmd -B verify`: 216 discovered, 206 successful, ten existing
environment-gated skips, zero failures/errors; executable packaging passed.
The skips are the pre-existing Stripe/native-FFmpeg/private-delivery/packaged-HLS
opt-ins. All eleven harness tests passed with `CATALOG_DOCKER_TESTS=1`, including
real owned Docker quota/teardown checks. No remote CI or production deployment is
claimed.

The completed workload returned exit 0 for complete measurement and retained
`stampede_target_passed=false`. Raw evidence is under
`.artifacts/catalog-load/20261211-143116-7ce5e0/`; verification/red-green logs are
under `.artifacts/catalog-diagnostics*.log`. Independent read-only review covered
classification, unchanged propagation, bounded labels, parser and report claims.
The owned Compose project was torn down; no containers or network remain.
