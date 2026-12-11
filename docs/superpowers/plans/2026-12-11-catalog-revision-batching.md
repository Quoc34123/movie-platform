# Catalog revision batching implementation

Execute inline in the existing isolated feature worktree, using TDD and one
independent read-only review. User approved continuing the measured bottleneck fix.
Spec: `docs/superpowers/specs/2026-12-11-catalog-revision-batching-design.md`.

- [x] Add controlled-query tests and observe RED before implementation.
- [x] Implement bounded cohort scheduling and integrate with revision diagnostics;
  run focused tests, preserve all existing invalidation/outage checks.
- [x] Independent read-only safety review; resolve important findings with tests.
- [x] Full backend verify/package, then four fixed-one-CPU Docker-generator
  workloads. Preserve raw counts, statuses, SQL, resource and failure evidence.
- [x] Publish local measured report and operating limits, verify cleanup and
  commit locally. No timeout/resource tuning, push or deployment.

Ruling: choose caller-led cohorts, rather than a timer/executor or cached revision,
to avoid new background resources and stale observations. Cap pending callers,
retain admission budgets and distinguish waiting-for-query from queue admission.

Review found a follower could return a completed result after its deadline if
rescheduled late. A controlled monotonic-clock test reproduced the failure;
completion now checks follower deadlines. Pre-interrupted registration also
failed before its fix. All eight focused revision tests pass, including shared
failure fan-out, admitted interruption isolation and late-reader freshness.
Independent re-review found no remaining important correctness issues.

Full verify/package passed: 224 discovered, 214 successful, ten existing skips,
zero failures/errors. Run `20261211-150211-fee0eb` completed all four workloads
with no transport/invalid responses and verified one CPU per API. Revision SQL
fell from 4,333 to 870, while 503s increased from 2,580 to 2,690 and the control
regressed from three to 128 errors. Performance acceptance remains failed.
Report: `docs/performance/catalog-revision-2026-12-11.md` with matching JSON.
Owned project `catalog-load-f483c71edb` containers/network were removed. Next is
profiling query/connection and JVM scheduling waits, not timeout/quota tuning.
Final independent report review confirmed raw scenario equality, aggregate
arithmetic, source/JAR fingerprints and the explicitly failed performance verdict.
