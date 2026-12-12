# Catalog authoritative revision batching - 2026-12-11

**Result: revision SQL fell from 4,333 to 870 across four workloads, but safe
HTTP 503 responses increased from 2,580 to 2,690. Performance acceptance failed.**
The concurrency-50 control regressed from three errors to 128. This implementation
is a measured scheduling experiment, not an accepted throughput improvement.
The comparison is sequential across separate fixtures, not a controlled repeated
A/B test; it establishes neither a universal regression size nor a speedup.

## Change and safety

The [previous diagnosis](catalog-failure-2026-12-11.md) identified revision
admission as the dominant rejection point. Caller-led batching now seals the
waiting cohort before starting an authoritative PostgreSQL SELECT. Every member
registers before that query starts; later arrivals need a later query. No completed
revision is reused for future calls. Thus a committed unpublish preceding a read
remains visible to its revision observation. Existing transaction bypass,
post-fill validation, revision keys and stale-owner fencing remain in place.
This does not promise linearizability after the final revision check.

Each coordinator allows 1,024 registered readers and only one physical revision
query at a time, replacing sixteen independent revision permits. Cohort admission
retains the 100 ms budget; admitted followers retain their overall deadline.
Executing leaders retain the one-second SQL timeout, so the coordination budget
is still not a hard end-to-end response deadline. Interruptions and expired
followers detach without canceling the shared query. There is no executor,
timer, background refresh or TTL cache of the revision.

The stricter physical query concurrency can cause head-of-line blocking. Fewer
queries alone do not justify adopting this scheduling policy as a performance
fix, especially given the control result. Keep performance acceptance open until
query/connection and JVM scheduling profiles distinguish the remaining waits.
Do not raise CPU quotas or timeouts merely to change the verdict.

## Reproduction and evidence

```powershell
cd backend
.\mvnw.cmd -B verify
cd ..
python tests/performance/catalog_load.py --skip-build --generator docker
```

Run `20261211-150211-fee0eb`, owned project `catalog-load-f483c71edb`, used JAR
SHA-256 `b60bc7a385435f42c718396c33e1bfecd538e3c5c215b04a1c935d767320bab6`,
built from `2755833` plus the batching source accompanying this report. Source
fingerprints are retained in the [machine-readable report](catalog-revision-2026-12-11.json).
Raw client/proxy rows, SQL, metrics, Redis INFO, runtime/image metadata, resource
snapshots and teardown logs remain under `.artifacts/catalog-load/20261211-150211-fee0eb/`.

The unchanged runner uses two API processes, each one CPU/768 MiB and 512 MiB heap;
actual Docker quota and cgroup `cpu.max=100000 100000` are checked for both APIs
in every scenario. PostgreSQL remains one CPU/512 MiB, Redis 0.25 CPU/128 MiB,
Nginx 0.25 CPU/64 MiB. The Docker-network generator has 256 MiB heap, 512 MiB memory
and no CPU quota. Dataset remains 1,000 movies (800 published), 50 genres and
1,000 memberships, with page limit 20. Redis timeout, lease, TTL, payload permits
and query timeout are unchanged. No worker or external provider is involved.

Both APIs kept their container identities throughout. All four scenarios delivered
1,000 unique requests to the proxy and exercised both APIs, with zero missing
proxy observations, transport errors or invalid bodies/headers. All 200/503
responses passed the runner's body/hash, request-ID and cache-header checks.
The 20-request wiring check had 20 successes, one fill, two payload SQL calls,
42 revision SQL calls and p95 140.62 ms. The fixture was completely removed;
no containers or network with its owned project label remain.

## Results

| Scenario | Concurrency | HTTP 200 | HTTP 503 | Revision SQL | Shared participants | Fills | Payload SQL | Total SQL | Client p95, seconds |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| movies-cold | 1000 | 161 | 839 | 198 | 711 | 101 | 198 | 513 | 9.836 |
| movies-warm | 1000 | 186 | 814 | 131 | 582 | 56 | 112 | 301 | 7.129 |
| genres-cold | 1000 | 91 | 909 | 85 | 344 | 5 | 5 | 95 | 9.238 |
| movies-control | 50 | 872 | 128 | 456 | 1348 | 0 | 0 | 456 | 1.017 |

The baseline revision SQL counts were 928/713/691/2,001; HTTP 503 counts were
823/849/905/3, and client p95 was 8.047/7.266/6.336/0.790 seconds, respectively.
Revision SQL decreased about 79.9% overall, with 2,985 additional admitted
participants sharing queries. The new `revision_query` physical-attempt event
exactly equals successful revision SQL counts in this run. `revision_shared`
includes admitted callers who later detach; neither counter is successful HTTP
requests. There can be multiple revision observations per request.

Fills count started suppliers, including failures. A movie fill normally executes
two payload statements and a genre fill one. Failed/canceled SQL may be absent
from PostgreSQL statistics, explaining why 101 started movie fills yielded 198
successful payload statements. Total SQL also includes transaction/other calls.
Do not equate one payload fill with one total query.

All four one-fill/all-success verdicts and all four p95-under-100-ms comparisons
failed. The primed control had zero payload loads and zero Redis failures, yet
still rejected 128 requests at revision admission. Revision batching demonstrably
removed duplicate SQL; it did not resolve the bounded waiting bottleneck.

## Failure attribution

| Scenario | Revision admission capacity | Revision admission deadline | Admitted revision deadline | Payload admission capacity | Payload admission deadline | Payload DB timeout | Fallback deadline | Total HTTP 503 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| movies-cold | 735 | 21 | 31 | 44 | 2 | 4 | 2 | 839 |
| movies-warm | 714 | 52 | 44 | 0 | 0 | 0 | 4 | 814 |
| genres-cold | 801 | 76 | 26 | 0 | 0 | 0 | 6 | 909 |
| movies-control | 128 | 0 | 0 | 0 | 0 | 0 | 0 | 128 |

The terminal failure-event sum exactly reconciles with HTTP 503 in each row;
no other terminal category was observed. Revision admission capacity includes
expiration of the 100 ms queue budget, not just reaching the 1,024-reader cap.
These counters do not identify whether initial or final revision checks waited,
nor separate JDBC execution, connection acquisition and JVM scheduling time.

| Scenario | Redis read timeout | Acquire timeout | Publish timeout | Release timeout |
|---|---:|---:|---:|---:|
| movies-cold | 246 | 39 | 0 | 1 |
| movies-warm | 124 | 0 | 0 | 0 |
| genres-cold | 49 | 3 | 0 | 1 |
| movies-control | 0 | 0 | 0 | 0 |

All 463 Redis failure events classified as client timeouts. Read/acquire/publish
sum to the legacy `redis_unavailable` count of 461; the two release failures are
separate. Events can overlap with HTTP failures or successful fallback and must
not be added to the terminal table. This measurement does not prove server
downtime or isolate the source of client completion delay. INFO snapshots are
retained outside HTTP timing; their cumulative command distributions are not
per-burst end-to-end latency measurements.

## Verification and next step

Controlled-query tests first failed before implementation. Review found late
rescheduling could revive an expired follower; a deterministic monotonic-clock
test reproduced it, alongside pre-interrupted registration. Both failed before
their fixes. All eight revision tests now pass, covering sealed-cohort freshness,
shared failure fan-out/recovery, bounded admission and interruption/deadline
isolation. Independent re-review found no remaining important correctness issues.

Full `mvnw.cmd -B verify` passed: 224 discovered, 214 successful, ten existing
environment-gated skips, zero failures/errors; executable JAR packaging passed.
The skips remain Stripe (one), native FFmpeg (seven), private-delivery E2E (one)
and packaged HLS worker E2E (one). All 19 existing real PostgreSQL/Redis public
cache tests passed, retaining stale-owner, unpublish/revision-race, rollback and
outage coverage. Logs are `.artifacts/catalog-revision-{red,focused,review-red,review-green,verify}.log`.
No API shape or external integration changed, and no remote CI/deployment is claimed.

The load runner returned exit 0 for complete measurement with
`stampede_target_passed=false`. Resource, JAR, proxy, physical-query and terminal
failure reconciliation assertions passed. The next investigation should profile
revision query/connection duration and JVM monitor/thread scheduling, especially
the control without Redis failures, before changing the concurrency policy again
or adding same-key Redis coalescing. This plan's implementation and measurement
are complete; Phase 07 performance acceptance remains open.
