# Catalog JFR diagnosis implementation plan

Execute inline in the existing isolated worktree. User asked to continue the
profiling step after the revision batching measurement. Scope is an opt-in load
harness diagnostic; no backend scheduling, API contract, timeout or resource tuning.

Design/ruling: reuse the verified JAR and existing JRE images. Start bounded JFR
recordings with each API, using a checked-in configuration; dump on graceful
shutdown to the owned evidence bind mount. Record host UTC measurement windows,
raw Prometheus connection-pool metrics and PostgreSQL execution durations.
Analyze only events overlapping a scenario, retain boundary limitations and
separate summed thread durations from elapsed wall time. Profiles add overhead
and are not a controlled throughput comparison with unprofiled measurements.

- [x] Add failing tests for opt-in isolation and missing recording detection.
- [x] Implement optional recording, raw metrics/windows and extraction; run harness
  tests and real Docker lifecycle checks. Keep default benchmark behavior intact.
- [x] Run four unchanged workloads using the existing verified JAR; verify JFR
  files, actual one-CPU quotas, exact proxy/client reconciliation and owned cleanup.
- [x] Analyze revision monitor waits, socket/connection waits, pinning and CPU
  samples with PostgreSQL timing; preserve unknowns and avoid an unproven fix.
- [x] Independent read-only review; report evidence, update next step and commit
  locally. No push, deployment or shared workspace changes.

Source base: `444bb23`. Baseline JAR SHA-256:
`b60bc7a385435f42c718396c33e1bfecd538e3c5c215b04a1c935d767320bab6`.

Outcome: run `20261211-173316-ccc894` completed all four workloads with JFR;
both recordings parse, cover all windows and report no data loss. Actual quotas
remain one CPU/API; owned project `catalog-load-35dae9faf1` was removed. Warm
registration entry has 479 recorded events, 461 above 100 ms and maximum 15.405 s;
its PostgreSQL revision mean is 1.222 ms. The admission clock starts after entry,
leaving a demonstrated bound gap. GC and throttling also overlap; no exclusive
root-cause percentage or lock-held duration is inferred.

The profiled run includes 58 invalid 504 responses and 42 client transport
failures, all with proxy observations. Preserve these as failures and do not
force API metric counts to reconcile to client 503 counts. Performance acceptance
remains failed. All 14 harness/analysis tests passed with the Docker check enabled;
backend/JAR unchanged, prior full backend verify reused explicitly. Next is a
contended-registration regression and deadline-aware coordination design before
an unprofiled comparison. Report: `docs/performance/catalog-jfr-2026-12-11.md`.

Independent final review recomputed raw event counts/clipped durations,
registration maxima, SQL/pool counters and workload statuses, and verified the
recording hashes/scenario equality. No important issues remained. Preserve the
worktree and commit locally; no integration, push or deployment is authorized.
