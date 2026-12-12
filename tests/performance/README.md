# Two-API Catalog measurement

Requirements: Java/Javac 21, Python 3.10+, Docker Desktop/Engine with Compose,
and enough memory for two 768 MiB API containers plus PostgreSQL, Redis and
Nginx. The generator uses a 256 MiB Java heap and runs on the host by default.

From the repository root:

```powershell
python -m unittest discover -s tests/performance -p 'test_*.py'
python tests/performance/catalog_load.py
```

The lightweight suite skips the optional Docker lifecycle check. To include it,
set `$env:CATALOG_DOCKER_TESTS='1'` before running unittest. It starts an owned
generator and two sleeping API stand-ins, verifies live CPU changes and ownership
guards, checks that teardown removes all containers and their network, and requires
the `eclipse-temurin:21-jre` image to be cached (`docker pull eclipse-temurin:21-jre`).

Use `--generator docker` to run the same workload through `http://proxy:8080`
inside the owned Compose network, bypassing Windows published-port forwarding.
The generator container has a 512 MiB memory limit and no CPU quota. It shares
Docker's allocation with the APIs and dependencies; it is not an external runner.

For a paired transport diagnosis, run:

```powershell
python tests/performance/catalog_load.py --skip-build --compare-generators
```

This uses the existing JAR and one fixture: a small wiring check, four 1,000-attempt
cold movie bursts in host/Docker/Docker/host order, then a primed Docker movie
control at concurrency 50. The Docker generator container is present throughout
the comparison. Each cold burst flushes only this fixture's Redis. Generator
placement is recorded per scenario, along with the host and container Java
versions and generator cgroup snapshots. Host Oracle/Windows and container
Temurin/Linux runtimes differ; improved delivery cannot be attributed exclusively
to port forwarding. The order reduces warm-up bias but does not eliminate shared
host contention or sequential-run effects. `--generator` selects the wiring check
placement when combined with `--compare-generators`; the paired sequence is fixed.

For a CPU quota diagnosis with Docker generation throughout, run:

```powershell
python tests/performance/catalog_load.py --skip-build --compare-api-cpu
```

This is mutually exclusive with `--compare-generators`. It runs the Docker wiring
check, four 1,000-attempt cold movie bursts at 1/2/2/1 CPUs per API, then primed
1,000-attempt controls at concurrency 50 with one and two CPUs per API. It overrides
`--generator` to Docker for every scenario. Docker updates the inspected, owned
API containers in place; it does not restart their JVMs or recreate their thread
pools. Each scenario records container IDs/start times, Docker quota and effective
`cpu.max`. The Compose manifest retains the initial one-CPU setting; use the actual
per-scenario state for comparisons. Redis, PostgreSQL, proxy and generator limits,
API heaps, timeouts, revision validation and dataset remain fixed. Increased API
quota changes total CPU contention on the shared host and does not establish
production capacity or identify specific Redis-client exception types.

The default command packages the backend, starts a uniquely named disposable
Compose project, seeds 1,000 movies (800 published), 50 genres and 1,000 genre
memberships, and warms both APIs outside measurement. Warm-up 503s are retained.
It then runs a 20-request wiring check and four exact 1,000-attempt scenarios:
cold movies, primed movies, cold genres at concurrency 1,000, and primed movies
at concurrency 50. A cold scenario starts with an empty fixture Redis; it does
not assert that every incoming request was a cache miss.

Each API starts with one CPU and a 512 MiB heap within its 768 MiB container. The
CPU comparison changes only the two APIs' live quota, as described above. PostgreSQL
gets one CPU/512 MiB, Redis 0.25 CPU/128 MiB and Nginx 0.25 CPU/64 MiB. These are
test-fixture limits, not evidence of a production host with four CPU/eight GiB.
No worker, external provider or production data is involved. All published ports
bind to loopback. Application settings are unchanged.

The Java generator prepares its workers and warms HTTP connections through
health before a ready/go handshake. Python snapshots per-API counters and
resets fixture-local pg_stat_statements before releasing the burst. Every
attempt has an index/request ID, status, body/header validity, client duration,
dispatch offset and observed upstream. Nginx disables cache and upstream
retries. Its access log is reconciled by request ID, including transport failures
whose proxy outcome may differ from the client's. The full response body hash
must match the frozen fixture response for every 200.
The dedicated fixture proxy uses listen backlog 4,096 and 4,096 worker connections
per worker to accommodate the attempted burst; this differs from the production
proxy's default backlog. Cgroup CPU throttling and memory-event counters are
snapshotted around each scenario. Their windows also include observation calls;
they are diagnostics, not precise CPU utilization during only the HTTP burst.

Artifacts under `.artifacts/catalog-load/<run>/` include CSVs, SQL fingerprints,
metric snapshots/deltas, per-scenario JSON, summary JSON, warm-up observations,
proxy/service logs, runtime metadata, image IDs, JAR hash, Compose configuration
and cleanup log. No cloud publication is performed. Cleanup targets only the
project generated by this invocation; artifacts remain on disk.

Exit 0 means measurement completed, even if a target failed. `--strict` returns
1 if any scenario fails the expected fill count (one cold, zero primed), complete
successful responses and two-backend coverage. Exit 2 means a broken/incomplete
measurement or setup/cleanup failure. The reported 100 ms p95 comparison and
literal one-total-SQL-query comparison are independent diagnostics, not hidden
inside that strict gate. `--skip-build` explicitly reuses an existing JAR and
records that choice and its SHA-256.

This exact-count runner complements duration/VU based `postman performance`
profiles. It does not establish sustained capacity, production p95, homepage
cache hit ratio or performance with an external generator. Keep payload fills,
payload SQL, revision SQL and total statement calls separate. The movie-page
supplier currently runs a page query plus a genre hydration query.

Instrumented JARs also export bounded `movie_catalog_cache_failure_total` series.
Snapshots and summed counts store them as `failure:<stage>:<cause>` alongside the
legacy event counters. These count overlapping failure events, not unique failed
requests; release failures are observed separately from legacy `redis_unavailable`.
See the [stage/cause definitions](../../docs/architecture/catalog-resilience-verification.md).
PostgreSQL statement counters cover successful executions; failed or canceled
SQL may be absent. They are not a count of every attempted SQL operation.

Revision-batching JARs expose `revision_query` (physical attempts) and
`revision_shared` (additional admitted participants sharing those queries).
These are separate from payload `load` and successful PostgreSQL executions.
`failure:revision_wait:*` records admitted follower deadline/interruption;
`failure:revision_admission:*` records rejection before its query starts.

For JVM diagnosis without changing the application JAR or quotas:

```powershell
python tests/performance/catalog_load.py --skip-build --generator docker --profile-jfr
python tests/performance/catalog_profile.py .artifacts/catalog-load/<run>
```

This opt-in mounts the owned evidence directory into both APIs, records waits,
socket reads, CPU samples and GC using `catalog-profile.jfc`, and gracefully stops
the APIs to dump `api1.jfr`/`api2.jfr` before teardown. Each recording has a rolling
128 MiB cap. Missing/invalid file headers fail the workload; the separate analyzer
must also parse both recordings, confirm window coverage and reject reported data
loss. Java 21 `javac` and `jfr` tools are required for offline analysis.

The analyzer retains full method/line stacks in `*-events.jsonl` and writes
`profile-analysis.json`. Raw per-API `.prom` snapshots retain pool counter/gauge
values. Host UTC windows surround go-file release and generator completion;
durations of crossing events are clipped, while maximums retain full-event time.
Event/thread sums overlap and must not be added as exclusive latency phases.
Profiler overhead, process pauses, snapshot boundaries and host/container clock
alignment limit interpretation; use an unprofiled run for acceptance comparisons.
See the [measured diagnosis](../../docs/performance/catalog-jfr-2026-12-11.md).
