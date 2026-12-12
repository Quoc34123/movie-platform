# Catalog resilience: implementation and verification

Implements the first Phase 07 resilience slice. The roadmap's performance
acceptance remains open. See the [design](../superpowers/specs/2026-12-11-catalog-resilience-design.md)
and [implementation plan](../superpowers/plans/2026-12-11-catalog-resilience.md).

## Behavior and limits

Public Catalog keys retain PostgreSQL revisions, typed public DTO validation,
48–72 second success TTLs and 8–12 second 404 TTLs. Same-key fills coordinate
through a ten-second owner lease in the existing single Redis instance. Atomic
Lua compares the owner token before publishing or releasing. An expired owner
retries rather than publishing. This is not a multi-Redis quorum lock.
Upgrade both APIs before measuring coordinated fills: an older API instance
still bypasses leases. No database migration is required by this slice.

Waiters poll with 25–75 ms jitter and stop waiting after two seconds. A changed
revision restarts coordination within a three-second budget. Safe overload
responses use 503 `SERVICE_UNAVAILABLE`, RFC 9457 and `Cache-Control: no-store`.
If serialization/publication fails, the current owner can serve its database
result; another request may need to fill again. Healthy, successful publication
is a condition of the one-payload-load claim.

Revision lookups use caller-led cohorts with at most 1,024 active readers per
coordinator and one physical query at a time, with a one-second statement timeout.
Each cohort is sealed before SQL starts; later arrivals require a new query.
No revision value is cached between calls and no background executor is used.
The timed query-start admission budget is 100 ms measured at method entry,
including acquisition of a fair interruptible registration/sealing gate. The
reader bound includes callers waiting to register. Admitted followers retain
their overall deadline; an executing leader retains the physical SQL timeout.
Per-call result signals and atomic cancellation let timeout, interruption,
completion and reader-permit release finish without reacquiring that gate.
The [JFR diagnosis](../performance/catalog-jfr-2026-12-11.md) motivated this change:
the previous admission clock started after an unbounded intrinsic-monitor entry.
JVM pauses and descheduling can still delay observing a deadline; this is not a
hard response-time guarantee.
Supplier loads have eight local permits and short read-only transactions with
one-second transaction/JDBC statement deadlines. Admission waits at most 100 ms.
Redis failures use these same bounded supplier permits and recheck revisions.
The two APIs each have their own permits. No database connection/transaction is
held while polling Redis. Callers already in a transaction bypass coordination
and retain their caller's transaction policy.

The coordination budget is not an end-to-end hard response deadline: active
Redis I/O, database connection acquisition, rollback and statement cancellation
have their own timeouts. A process pause can outlive a lease; stale publication
remains fenced, while the next owner may perform another load. Revision checks
do not promise linearizability after the final check, and existing clients may
cache public successes for sixty seconds.

TMDB jobs fetch once per actual attempt. Network/timeouts, 429 and 5xx use
durable retry scheduling with exponential equal jitter (base two seconds, capped
at five minutes); valid numeric or HTTP-date Retry-After is a lower bound capped
at fifteen minutes. Invalid payloads and other statuses preserve existing fields
and retain bounded ordinary failure handling; they do not count as provider
outages. No response bodies or credentials enter errors.

The worker-local breaker opens after five consecutive transient completions,
waits thirty seconds and admits a single half-open probe. Generation checks
discard callbacks from previous open/half-open generations. A successful or
nontransient probe closes it. Missing configuration is checked before admission.
Restart resets breaker state; this does not enforce a global TMDB rate quota.

`JobRetry` consumes the actual attempt. `JobDeferred` returns the attempt and
sets `available_at` through a transaction fenced by the live claim token/lease,
including the final attempt. Ordinary job errors keep their old retry delay.
Deferred outages can remain queued indefinitely; `last_error='JobDeferred'`
distinguishes waiting work from success. Operator recovery is still needed for
jobs that exhaust actual attempts or crash on their final claim.

## Measurements and reproduction

Counters use bounded labels only:

- `movie.catalog.cache{event=load|hit|wait|wait_timeout|rejected|redis_unavailable|revision_query|revision_shared}`
- `movie.catalog.tmdb{event=opened|deferred|retry}`

Additional diagnostic counter: `movie.catalog.cache.failure{stage,cause}`,
exported as `movie_catalog_cache_failure_total`. Values come only from enums;
keys, payloads, SQL, exception class names/messages and request identifiers are
never labels. Causes are `timeout`, `connection`, `command`, `other`, `capacity`,
`deadline`, `interrupted`. Recognized timeout types take precedence over wrapping
connection exceptions; unknown exceptions remain `other`. A connection category
can include failed connection acquisition, not only a broken network.

| Stage | Meaning |
|---|---|
| `redis_read` | Reading a public cache entry |
| `redis_acquire` | Acquiring the owner lease |
| `redis_publish` | Publishing through the owner-fenced script |
| `redis_release` | Releasing the owner lease; failure remains swallowed |
| `revision_admission` | Local admission to the authoritative revision query |
| `revision_wait` | Admitted follower exceeded its deadline or was interrupted |
| `payload_admission` | Local admission to the database supplier |
| `revision_database` | Failure executing/acquiring a connection for revision SQL |
| `payload_database` | Supplier/transaction setup or database failure |
| `coordination_wait` | Lease wait timeout, coordination deadline or interruption |
| `fallback` | Database fallback loop exhausted its deadline |

Failure counters count events, not unique failed HTTP requests. A request can
record a Redis failure, fallback rejection and release failure; a publish/release
failure can accompany a successful authoritative response. Detailed release
events do not increment the legacy `redis_unavailable` event, preserving its
previous meaning. Admission causes distinguish an exhausted overall deadline
from the local capacity wait budget observed at rejection. `revision_query` counts
physical query attempts; `revision_shared` counts additional admitted participants,
including those who subsequently detach. Shared database failure counters count
affected callers. Revision fencing, payload permits and physical timeouts remain
unchanged; revision admission now uses the bounded cohorts described above.

The load runner flattens these series to `failure:<stage>:<cause>` within each
API's metric snapshot and summed scenario counters. Missing series are zero;
older JARs do not expose this family. Verify the recorded JAR hash before comparing
diagnostic coverage across runs.

The [failure-classification measurement](../performance/catalog-failure-2026-12-11.md)
records the new diagnostic JAR and its full verification (216 discovered tests,
206 successful, ten existing skips), plus four actual two-API workloads. Revision
admission dominated observed 503s and Redis failures classified as client timeouts;
performance acceptance remains open.

The [revision batching experiment](../performance/catalog-revision-2026-12-11.md)
uses the cohort scheduling described above. Full verification passed 224 discovered
tests, 214 successful and ten existing skips. Revision SQL decreased from 4,333 to
870 across four workloads, but safe 503s increased and the control regressed.
This scheduling policy has not earned performance acceptance; query/connection
and JVM scheduling profiling remains next.

The [admission deadline fix](../performance/catalog-admission-2026-12-11.md)
implements timed registration and gate-independent completion described above.
Full verification passed 230 discovered tests, 220 successful and ten existing
skips. The unprofiled workloads still failed acceptance: 503s increased to 3,141.
Current `revision_admission:capacity` cannot separate the reader cap, gate wait
and query-start queue budget; that distinction remains the next diagnostic step.

Meter names are exported in Prometheus's normalized form. `load` counts supplier
invocations, including 404 and failed loads, rather than SQL statements.

```powershell
cd backend
.\mvnw.cmd -B verify
cd ..
postman spec lint backend/src/main/resources/static/api/v1/openapi.json --issueType=syntax --no-report-events
postman collection lint postman/collections/catalog-resilience -f warning
.\tests\resilience\Test-CatalogDiscovery.ps1 -AdditionalCollection postman/collections/catalog-resilience
```

The integration tests exercise real PostgreSQL/Redis with 32 concurrent reads
across two cache instances, verifying exactly one supplier invocation for a
positive key and a 404 key. They also cover stale owner publication/release,
revision races, corrupt data, transaction rollback, bounded Redis outage
fallback, held-lease HTTP 503 and slow-SQL cancellation. These are two instances
inside one JVM, not two deployed API processes or a throughput benchmark.

TMDB client tests use loopback HTTP fixtures; breaker tests use a controlled
monotonic clock. Queue tests use real PostgreSQL. The packaged smoke harness
owns disposable loopback PostgreSQL/Redis and one API, runs saved Postman checks
against a held lease, releases it and verifies rename/unpublish plus real Redis
pause/recovery. It does not contact TMDB or publish results to a cloud workspace.

Initial full verification passed: 209 discovered tests, 199 executed successfully, ten environment-gated skips, zero failures/errors. The ten skips are the existing opt-in Stripe simulation (one), native FFmpeg (seven), private-delivery E2E (one) and packaged HLS worker E2E (one). They were not enabled for this cache/TMDB slice. Final `mvnw.cmd -B verify` after review fixes passed: 211 discovered tests, 201 executed successfully, ten skips, zero failures/errors; executable JAR packaging passed. OpenAPI syntax lint and the saved contention collection lint passed with no issues. Packaged smoke verification passed with four saved Catalog requests plus the saved held-lease request (one assertion group, zero failures, about two-second response time). The same disposable fixture verified rename/unpublish and actual Redis pause/recovery. Evidence is local under `.artifacts/catalog-search-browse/` and `.artifacts/catalog-resilience/`; no remote CI run is claimed.

Read-only review found and reproduced two important edge cases: oversized 429 bodies were classified as invalid payloads, and supplier transaction setup failures escaped as 500. Both received regression tests that failed before the fix; the final suite includes them.

Deferred minor: the exported delay signals accept a positive sub-millisecond Duration while the defer store requires at least one millisecond. Current breaker callers always emit millisecond delays, so this does not affect their scheduling. Normalize this contract if another caller needs sub-millisecond values.

## Provider evidence and remaining acceptance

Provider discovery used Orbit's TMDB movie-details endpoint brief
(`urn:orbit:endpoint:v1:aNIlwdYmVHcDq9J75Mb5VK5U5DfROGck:tmdb:get-movie-details`)
and the primary [TMDB rate-limit documentation](https://developer.themoviedb.org/docs/rate-limiting).
The implementation retains server-side Bearer authentication and `/3/movie/{id}`.
Local Retry-After fixtures test our policy; they do not prove the provider always
supplies that header. Owner fencing follows the primary
[Redis lock guidance](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/).

Installed Postman CLI 1.75 has no `status` command, so authenticated team-wide
consumer discovery was unavailable. No absence of external consumers is claimed.
No live TMDB credential, real-provider fault injection or hosted simulation was
used; local HTTP fixtures establish client behavior only.

The [two-process load measurement](../performance/catalog-load-2026-12-11.md)
now records four 1,000-attempt scenarios with separate fill/revision/payload SQL
counts, errors and p95. The measured burst/latency targets failed; only the
concurrency-50 control delivered all 1,000 attempts to the proxy, with 13 safe
503 responses. Connection loss, Redis access-error metrics and API CPU throttling
remain diagnostic findings, rather than accepted performance evidence.

Still required: successful 1,000 same-key arrivals across two API processes, payload-load and
revision-SQL counts separately, representative dataset/host/load duration/error
rates, live TMDB acceptance and Phase 07 performance targets. Bounded admission
may return 503 under burst overload; disclose rejection rates. The current
revision scheme performs SQL on cache hits, so one payload load does not mean
one total database query.
