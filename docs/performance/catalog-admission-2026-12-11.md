# Catalog admission deadline fix - 2026-12-11

**Result: contended registration, cancellation and completion no longer depend
on unbounded monitor acquisition. Performance acceptance still failed: HTTP 503s
increased from 2,690 to 3,141 across the four measured workloads.**
The concurrency-50 control returned 228 errors versus 128 previously. This fixes
the admission-policy gap identified by [JFR](catalog-jfr-2026-12-11.md); it is not
an accepted throughput improvement or a hard end-to-end latency guarantee.

## Change and safety

The coordinator calculates the earlier of the caller's overall deadline and its
100 ms admission budget at method entry. A nonblocking reader permit is acquired
before registration, so the 1,024-reader cap now includes callers waiting for the
gate. A fair `ReentrantLock.tryLock` uses the remaining admission time and can be
interrupted. Registration and cohort sealing still share this gate: readers
registered after sealing cannot join that query's older snapshot.

Admitted calls wait on individual semaphore signals and atomic status/outcomes.
Completion, timeout/interruption cancellation, pending removal and reader-permit
release do not acquire the gate. Completed/cancelled calls cannot be revived by
a late query result. Expiry retries a concurrent admission transition rather than
applying the earlier pending deadline to an admitted reader. State and remaining
time are resampled after gate acquisition. One timestamp governs the leader's
admission check and cohort sealing, ensuring the leader belongs to its own batch.

One physical revision query still runs per coordinator; SQL and metric callbacks
run outside the gate. Query failures fan out, release leadership and allow later
reads to recover. Completion wakes its admitted cohort and the pending readers;
pending traversal is bounded by the reader cap. This retains pending broadcast,
rather than combining the fix with another signaling or concurrency experiment.
No executor, retained revision TTL, background refresh or database migration is
introduced. Transaction bypass, post-fill validation and stale-owner fencing remain.

Physical query timeout stays one second. An executing leader retains that SQL
policy; JVM pauses, OS scheduling, connection acquisition and JDBC cleanup can
still delay completion. The local admission policy starts inside Catalog revision
reads, not when the client dispatches HTTP. The regression tests establish progress
while the gate is held; they do not establish a 100 ms maximum HTTP response time.

## Verification and reproduction

Five held-gate regressions first failed on the previous implementation: three
assertion failures and two future timeouts. They cover registration budget,
earlier overall deadline, registration interruption, queued timeout/cleanup and
query completion/leadership release. All eight existing revision tests passed in
that RED run. After implementation, a focused 34-test run passed, including all
19 real PostgreSQL/Redis cache tests and both diagnostic tests. A further test
verifies that admitted followers receive completion while the gate remains held;
the final focused revision run passed all 14 tests.

Independent concurrency review found no remaining important correctness issues
after the phase-aware expiry and bounded wake refinements. Full backend
`mvnw.cmd -B verify` passed: 230 discovered, 220 successful, ten existing gated
skips, zero failures/errors; executable JAR packaging passed. The skips remain
Stripe (one), native FFmpeg (seven), private-delivery E2E (one) and packaged HLS
worker E2E (one). Existing unpublish, revision-race, rollback, stale-owner and
Redis outage checks passed. No API contract or external dependency changed.

```powershell
cd backend
.\mvnw.cmd -B verify
cd ..
python tests/performance/catalog_load.py --skip-build --generator docker
```

Run `20261211-181020-01d994`, owned project `catalog-load-317ffbc969`, used newly
verified JAR SHA-256
`48e56ba2610745b495e60bba9487e8eae517880c6004059d7ebaa212997910e8`,
built from `7cc88ca` plus this fix. Source fingerprints and full scenario evidence
are in the [JSON report](catalog-admission-2026-12-11.json). RED/focused/full logs
are `.artifacts/catalog-admission-*.log`; raw workload evidence is under
`.artifacts/catalog-load/20261211-181020-01d994/`.

JFR is disabled in this run. Both API processes retain one CPU/768 MiB with
512 MiB heaps, and the runner verifies actual Docker quotas and cgroup
`cpu.max=100000 100000`. PostgreSQL remains one CPU/512 MiB, Redis 0.25 CPU/128 MiB,
proxy 0.25 CPU/64 MiB; the Docker-network generator has no CPU quota, 512 MiB
memory and 256 MiB heap. Dataset stays 1,000 movies (800 published), 50 genres,
1,000 memberships, limit 20. No timeout, lease, payload-permit or CPU tuning.

Compare with the [last unprofiled batching run](catalog-revision-2026-12-11.md),
not the slower JFR run. These are sequential separate fixtures, not a randomized
or repeated A/B comparison. They do not isolate a universal regression magnitude.

## Measured results

| Scenario | Concurrency | HTTP 200 | HTTP 503 | Revision SQL | Shared participants | Fills | Payload SQL | Total SQL | Client p95, seconds |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| movies-cold | 1000 | 54 | 946 | 110 | 264 | 33 | 66 | 222 | 9.770 |
| movies-warm | 1000 | 33 | 967 | 35 | 84 | 0 | 0 | 35 | 5.947 |
| genres-cold | 1000 | 0 | 1000 | 222 | 178 | 8 | 8 | 238 | 7.270 |
| movies-control | 50 | 772 | 228 | 413 | 1215 | 8 | 16 | 437 | 1.000 |

All 4,000 indexed attempts reached the proxy, with 1,000 unique observations per
scenario, both APIs exercised and zero transport errors or invalid responses.
All received responses passed the application's body/hash, request-ID and cache
header checks. The wiring run had 20 valid successes, one fill, two payload SQL
calls, 42 revision SQL calls and p95 105.99 ms. The APIs retained their container
identities throughout. The owned containers and network were completely removed.

Previous 503 counts were 839/814/909/128; revision SQL was 198/131/85/456, and
p95 was 9.836/7.129/9.238/1.017 seconds, respectively. This run executed 780
revision statements versus 870 and admitted 1,741 additional shared participants
versus 2,985. Physical-attempt events exactly matched successful revision SQL
counts in this measurement. Reduced SQL and lower observed p95 with more rejected
requests are not evidence of improved accepted throughput.

All four one-fill/all-success and p95-under-100-ms verdicts failed. Fills count
started suppliers, not unique successful responses or total SQL. Movie suppliers
normally execute two payload statements and genre suppliers one; transaction and
other statements are separate. The primed control still performed eight fallback
fills. No sustained capacity, production p95 or homepage hit ratio is established.

## Remaining rejection point

| Scenario | Revision admission capacity | Revision admission overall deadline | Payload admission capacity | Coordination wait timeout | HTTP 503 |
|---|---:|---:|---:|---:|---:|
| movies-cold | 924 | 3 | 19 | 0 | 946 |
| movies-warm | 967 | 0 | 0 | 0 | 967 |
| genres-cold | 989 | 0 | 0 | 11 | 1000 |
| movies-control | 228 | 0 | 0 | 0 | 228 |

Terminal event sums match HTTP 503 in every row. No admitted-revision deadline
failure or other terminal category had a positive delta in this run. The 3,108
revision `capacity` events can mean the reader cap, timed gate acquisition or
expiration while queued for a query; the current metric does not separate them.
Three more requests exhausted their overall deadline before revision admission.
This identifies the rejection phase, not the exclusive cause of the remaining load
failure. It does not prove every local wait was within 100 ms under JVM scheduling.

Redis client timeouts totaled 212: read/acquire were 112/16, 1/0, 46/29 and 8/0
in table order, with no publish/release errors. Redis events can overlap with HTTP
failures or successful fallback; do not add them to terminal counts. The warm
scenario had zero payload SQL and only one Redis timeout, yet 967 revision
admission rejections. Remaining overload cannot be attributed only to payload
fills or Redis errors.

Successful revision execution at PostgreSQL averaged 0.232/0.224/0.137/0.321 ms,
with maxima 3.027/0.849/7.018/12.690 ms. These are server execution measurements,
not full JDBC round trips: connection acquisition, transport, client execution and
thread scheduling are excluded. Failed/canceled SQL can be absent. No new JFR or
per-phase timer was collected, so the new timed gate and query-start wait cannot
yet be ranked by duration.

The next step is to separate gate acquisition and waiting for query start from
the physical JDBC interval using bounded diagnostics. Reassess the combination
of one physical query, fair registration and the 100 ms start budget against the
burst target before changing another concurrency policy. Preserve fresh cohorts
and the new contended-registration regressions. Do not treat more reader slots,
larger CPU quotas or longer timeouts as an accepted fix without measurement.
