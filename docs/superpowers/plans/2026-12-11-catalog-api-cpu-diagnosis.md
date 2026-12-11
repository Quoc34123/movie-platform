# Catalog API CPU quota diagnosis

Continue the placement diagnosis with systematic debugging and inline execution.
Use the existing isolated `feature/catalog-resilience` worktree and unchanged JAR.

Hypothesis: API CPU quota contributes to Redis access failures, fallback amplification
and safe 503s. Vary only the two APIs' live CPU quota with a Docker-network generator.
Keep JVMs running, Redis/PostgreSQL/proxy limits, timeouts, revision checks, dataset
and request validation fixed. A larger quota is an experiment, not production tuning.

- [x] Write a failing real Docker regression check for owned in-place quota updates,
  cgroup verification and rejection of unowned containers; implement the minimal harness.
- [x] Run cold bursts at 1/2/2/1 CPUs per API, 1,000 attempts/concurrency 1,000 each,
  then 1,000-attempt primed concurrency-50 controls at each quota. Preserve all evidence.
- [x] Compare complete response accounting, cache/SQL counts and resource deltas.
  Publish a report that distinguishes causal evidence from remaining hypotheses.
- [x] Obtain one independent read-only review, verify the affected suite and owned
  teardown, and commit locally. No API behavior changes, push or deployment.

Live Docker updates must target inspected containers with matching project/service
labels. Save actual `cpu.max`, Docker quota, IDs and start times with every scenario;
verify no restart. JVM startup-derived thread pools are intentionally not resized.
The larger quota changes aggregate available API CPU from two to four CPUs and can
shift contention on this shared host; it does not establish production capacity.

Redis failure categories remain unknown with the current JAR. Even if quota changes
improve counters, do not assert that every Redis failure was a timeout or server outage.

Outcome: `20261211-130434-a94e91` completed all 6,000 measured attempts plus 20
wiring requests; no transport or validation failures. Cold two-CPU bursts returned
860/955 safe 503s; primed controls improved from 916 to 969 successes at two CPUs.
Latency improved in these samples, but acceptance remains failed. See
`docs/performance/catalog-api-cpu-2026-12-11.md` and matching JSON.

Verification: real Docker ownership/quota check failed before the methods existed,
then all ten tests passed with `CATALOG_DOCKER_TESTS=1`. Each live update verified
Docker quota against cgroup `cpu.max` and preserved IDs/start times. All six
scenario identity snapshots agree; logs contain one startup per API. JAR hash
unchanged, Java compilation and actual load completed, owned project fully removed.
No backend suite rerun for this harness/documentation-only change.

Independent review found no critical/important implementation issues. Minor
limitation retained and documented: quota/identity snapshots occur before each
scenario, not continuously or after each burst. No continuous no-restart claim.
Next: classify bounded Redis causes and revision/payload/deadline admission
stages with fixed resources, before proposing behavior changes.
