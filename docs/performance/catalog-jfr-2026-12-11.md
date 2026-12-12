# Catalog JVM wait diagnosis - 2026-12-11

**Finding: revision cohort registration and monitor reacquisition are material
waiting sites. The 100 ms admission clock starts after entering `synchronized`,
so it cannot bound that entry wait.** In the profiled warm-movie workload,
479 registration monitor-entry events were recorded, 461 longer than 100 ms,
with a maximum of 15.405 seconds. Revision SQL averaged 1.222 ms at PostgreSQL.

This establishes a gap in the scheduling policy's admission bound and identifies
where application threads block. It does not establish how much time the monitor
was held, prove that lock contention alone caused every 503, or isolate the
effect of GC, CPU throttling and profiling overhead. Performance acceptance
remains failed; no backend fix is included in this diagnostic change.

## Method and reproduction

Continue from the [batching experiment](catalog-revision-2026-12-11.md), using
exactly its verified JAR, SHA-256
`b60bc7a385435f42c718396c33e1bfecd538e3c5c215b04a1c935d767320bab6`.
Source base is `444bb23`. Only the load harness and offline analysis tools change.

```powershell
python tests/performance/catalog_load.py --skip-build --generator docker --profile-jfr
python tests/performance/catalog_profile.py .artifacts/catalog-load/20261211-173316-ccc894
```

Run `20261211-173316-ccc894`, owned project `catalog-load-35dae9faf1`, retains
the existing JRE image and one CPU/768 MiB per API with 512 MiB heaps. Every
scenario verifies Docker quota and effective `cpu.max=100000 100000` for both
APIs. PostgreSQL, Redis, proxy, Docker generator, dataset, timeouts, leases,
payload permits and revision scheduling are unchanged from the preceding report.
No external provider, worker or user data is involved.

The opt-in mode adds bounded startup recordings, dumped at graceful shutdown into
the owned evidence directory. A checked-in JFC enables monitor enter/wait, park
and pinning events above 1 ms, socket reads at zero threshold, CPU samples at
20 ms, GC pauses and data-loss events. Each recording has a rolling 128 MiB cap.
Raw Prometheus snapshots preserve connection acquisition/use counters and pool
gauges. PostgreSQL snapshots add execution mean/min/max/stddev. Default runs do
not record JFR or add evidence mounts to API containers.

Both recordings parsed through the standard JDK consumer and cover every measured
window, with zero reported data-loss events: API 1 has 26,323 events/3,108,967
bytes; API 2 has 23,787 events/3,099,513 bytes. Neither reached the size cap. The
offline extractor retains full method/line stacks in JSONL; the committed
[JSON report](catalog-jfr-2026-12-11.json) retains bounded stack excerpts,
recording hashes, coverage bounds, raw workload results and pool/event summaries.

Windows use host UTC around go-file release and generator completion. They include
polling/exec overhead and assume host/container clocks align; they are not exact
server request boundaries. Events crossing a boundary are included with duration
clipped to the window. Event maximums retain the full event duration. Summed
thread durations are not elapsed request latency, and monitor-wait/reacquisition
events may overlap: do not add event-type totals as disjoint phases. Metric and
resource snapshots are outside HTTP timing and can include late completion and
observer work. CPU samples are observations, not calibrated CPU percentages.

JFR records monitor contention and thread waits; its duration includes scheduling
and pauses. This interpretation follows the primary
[JDK 21 JFR performance guide](https://docs.oracle.com/en/java/javase/21/troubleshoot/troubleshoot-performance-issues-using-jfr.html).
Recording configuration uses the standard
[JFR configuration mechanism](https://docs.oracle.com/en/java/javase/21/jfapi/flight-recorder-configurations.html).

## Workload outcomes and measurement limits

| Scenario | Concurrency | Valid 200 | HTTP 503 | HTTP 504 | Client transport errors | Invalid received responses | Client p95, seconds |
|---|---:|---:|---:|---:|---:|---:|---:|
| movies-cold | 1000 | 17 | 960 | 23 | 0 | 23 | 21.702 |
| movies-warm | 1000 | 0 | 923 | 35 | 42 | 35 | 28.027 |
| genres-cold | 1000 | 0 | 1000 | 0 | 0 | 0 | 18.679 |
| movies-control | 50 | 244 | 756 | 0 | 0 | 0 | 4.915 |

Each row has 1,000 indexed client attempts and 1,000 unique proxy observations
across both APIs. The 58 received 504 responses failed the runner's application
response validation; they are not valid safe Catalog 503s. In warm movies, 42
client transport failures still reached the proxy; proxy/client outcomes for
those attempts remain separately recorded. Do not claim all responses were valid
or all clients received an HTTP response. Wiring passed with 20 valid successes.

These outcomes are substantially worse than the unprofiled run. They are
diagnostic observations under profiling, not an isolated estimate of profiler
overhead or a controlled before/after throughput comparison. Server requests can
finish after a client/proxy timeout and around metric snapshot boundaries; this
run's terminal event deltas are not a one-to-one attribution of client statuses.
Do not force terminal sums to match 503s or compare the primed control as if it
had zero fallback: it started 44 payload fills and recorded Redis timeouts.

## Monitor evidence

The following totals combine both API recordings, retaining only events whose
stacks contain `CatalogRevisionReads`. Durations sum clipped thread time.

| Scenario | Monitor-enter events | Monitor-enter thread-seconds | Maximum entry, seconds | Object.wait events | Wait thread-seconds | Registration entries over 100 ms / recorded |
|---|---:|---:|---:|---:|---:|---:|
| movies-cold | 771 | 541.542 | 3.806 | 1566 | 369.354 | 320 / 407 |
| movies-warm | 833 | 3731.805 | 15.405 | 749 | 172.534 | 461 / 479 |
| genres-cold | 980 | 2659.682 | 7.892 | 845 | 182.212 | 512 / 521 |
| movies-control | 678 | 251.410 | 5.300 | 1550 | 230.969 | 236 / 334 |

Registration entry stacks point to `CatalogRevisionReads.read:50/51`, before
`now` and `admissionDeadline` are calculated. Other entry events include the
loop monitor, completion/cleanup and `Object.wait0` monitor reacquisition.
Registration-entry maxima are 3.592/15.405/7.892/5.198 seconds in table order.
Even with a correct follower deadline check after wakeup, a thread must reacquire
the monitor before observing expiry and must enter it again for cleanup.
The 1,024-reader cap also starts after initial monitor entry; it does not bound
threads already contending for registration.

This is an implementation-level reason the nominal local admission budget can be
exceeded. The profile does not imply that application code continuously held the
lock for those durations. `notifyAll` followed by many contenders and an unfair
monitor is a plausible amplification mechanism, but needs a controlled scheduling
comparison before being called the sole cause.

No profiled event thread was marked virtual and no virtual-thread-pinning event
was recorded. The observed request paths use Tomcat platform executor threads;
this evidence does not support diagnosing virtual-thread pinning as the issue.

## SQL, connection and runtime evidence

| Scenario | Revision SQL calls | Server execution total, ms | Server mean, ms | Server max, ms | Revision-stack socket-read events | Socket-read thread-seconds |
|---|---:|---:|---:|---:|---:|---:|
| movies-cold | 197 | 263.977 | 1.340 | 193.459 | 239 | 11.095 |
| movies-warm | 43 | 52.549 | 1.222 | 8.815 | 62 | 2.840 |
| genres-cold | 33 | 28.136 | 0.853 | 3.949 | 52 | 2.395 |
| movies-control | 302 | 346.727 | 1.148 | 108.195 | 364 | 14.560 |

Socket events are not one-to-one queries: protocol operations and connection
validation can read multiple times. Client socket durations include transport,
waiting and JVM scheduling absent from server execution timing. Failed/canceled
SQL may be absent from PostgreSQL statistics. Server timings do not establish
that all database interactions are fast, but repeated seconds-long revision SQL
execution is not demonstrated by these successful-query rows.

| Scenario | Pool acquisitions | Acquisition thread-seconds | Mean acquisition, ms | Pool timeout increments | Connection-use thread-seconds |
|---|---:|---:|---:|---:|---:|
| movies-cold | 270 | 12.642 | 46.823 | 0 | 55.745 |
| movies-warm | 44 | 5.364 | 121.899 | 0 | 10.232 |
| genres-cold | 34 | 3.083 | 90.687 | 0 | 7.314 |
| movies-control | 346 | 16.934 | 48.943 | 0 | 75.164 |

These counters combine both pools and all acquisitions in their snapshot windows,
including payload/validation work. Acquisition includes more than waiting for an
idle connection: captured stacks include Hikari connection validation with
PostgreSQL socket reads. Zero timeout increments does not prove absence of pool
waits or long outliers. Categories prioritize a revision frame over nested
connection/JDBC frames; do not interpret a missing standalone connection group
as zero connection delay. Before/after pool gauges cannot establish peak occupancy.

Both APIs consumed roughly one CPU-second per wall-second in observation windows,
and cgroup throttled-time counters increased substantially. These counters are
not an exclusive HTTP timer; kernel throttled time is not a simple elapsed-time
percentage. GC pause events also overlap the request windows, with an individual
pause as long as 3.325 seconds. Do not add pauses from separate JVMs into one
wall-time fraction, or subtract GC/socket/monitor totals as independent phases.
Sparse CPU samples include security/framework, Redis, logging and revision/JDBC
paths; they do not establish a single CPU hotspot or rule out scheduling effects.

## Verification and next action

Harness tests first failed for absent opt-in recording behavior and missing-file
detection. The analysis overlap test also failed before the analyzer existed.
After implementation, all 14 harness/analysis tests pass with the Docker lifecycle
check enabled. Recording parsing, coverage, no reported data loss, effective CPU
quota and unique proxy accounting were checked against actual artifacts.
Both API recordings were dumped before the existing owned-project teardown;
no containers or network with project label `catalog-load-35dae9faf1` remain.
Independent read-only review recomputed the raw event/SQL/pool tables and checked
recording hashes, scenario equality and interpretation; no important issues remained.

Backend sources and the JAR were unchanged, so this step reuses the preceding
full verification of 224 discovered/214 successful tests and ten existing skips;
it does not claim a new backend verification run. No API shape, dependency,
production setting, deployment or remote CI changed.

The next fix should make revision registration honor a deadline measured from
method entry, using an admission primitive whose acquisition can time out or be
interrupted. Completion and cleanup must still release leadership and preserve
fresh cohort observations; replacing one monitor call alone is insufficient.
Add a deterministic contended-registration regression before implementation and
retain follower expiry/interruption/freshness tests. Compare the revised design
under the same unprofiled resources before calling it a performance fix; evaluate
targeted signaling separately if contention persists. Do not add a revision TTL
or increase timeout, CPU or pool size to conceal the waiting defect.
