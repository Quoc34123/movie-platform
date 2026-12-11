# Catalog admission deadline implementation plan

Execute inline in the existing isolated worktree. User authorized the next fix
after the JFR diagnosis; source base `7cc88ca`.

Design/ruling: measure the admission deadline at method entry. Use a fair,
interruptible timed registration/sealing gate, bounded reader permits acquired
before waiting for that gate, and independent per-call completion signals.
Pending callers may re-enter the timed gate to lead the next sealed cohort;
admitted callers only await their own signal/result. Atomic per-call state and
a concurrent pending queue let cancellation, completion and permit release finish
without reacquiring the gate. No SQL or metric callback runs while it is held.

Keep one physical revision query per coordinator, the existing 100 ms admission
budget, 1,024 reader bound and one-second SQL timeout. Retain fresh sealed cohorts,
post-fill validation, transaction bypass, interruption semantics and bounded
diagnostic labels. Leaders retain the physical SQL timeout; this still cannot
promise a hard response deadline across JVM pauses, scheduling or JDBC cleanup.
This fixes timed admission and completion ownership, not Redis timeout policy.

- [x] Reproduce blocked registration, registration interruption, queued timeout
  cleanup and query completion behind a held coordination gate before the fix.
- [x] Implement deadline-aware registration and independent completion/cancellation;
  pass focused revision and existing PostgreSQL/Redis cache tests.
- [x] Independent read-only concurrency review; resolve important findings.
- [x] Full backend verify/package and the four unchanged Docker workloads without
  JFR. Check actual quotas, payload/revision SQL, statuses and artifact integrity.
- [x] Report results and limitations, confirm owned teardown, update operating
  documentation and commit locally. Performance acceptance requires measurements;
  no quota/timeout tuning, push or deployment.

Evidence: five new gate-held tests failed the previous coordinator (three
assertion failures, two timeout errors), while all eight existing revision tests
passed. Initial focused implementation passed 34 tests, including the 19 real
PostgreSQL/Redis cache tests and two diagnostic tests.

Ruling: per-call state is a typed atomic status/outcome. Expiry uses CAS and retries
if a leader admits the caller concurrently, so the earlier admission deadline
cannot cancel an already-admitted caller with a valid overall budget. Recompute
state/time after timed gate acquisition. Use one sample for leader admission and
cohort sealing; bound pending wake traversal to the reader cap. Completion does
not require gate acquisition. Retain pending wakeup broadcast for this experiment;
do not combine it with another signaling/concurrency-policy optimization.
Final focused run passed all 14 revision tests, including admitted followers
receiving completion while the gate remains held. Independent refined concurrency
review found no remaining important correctness issues.

Full verify/package: 230 discovered, 220 successful, ten existing skips and zero
failures/errors. Run `20261211-181020-01d994` completed four unprofiled workloads
with one CPU/API and no transport/invalid responses. HTTP 503 increased from
2,690 to 3,141; revision SQL changed 870 to 780. All terminal event sums match
HTTP 503 in each row. Owned project `catalog-load-317ffbc969` was removed.
Report: `docs/performance/catalog-admission-2026-12-11.md` with matching JSON.
The local policy gap has regression coverage; throughput/latency acceptance
remains failed. Next: distinguish gate, query-start and JDBC intervals before
another concurrency-policy experiment, rather than tuning timeout/quota values.
Final independent review verified workload counts, terminal reconciliation, SQL
timings, source/JAR fingerprints and full verification totals. It found no
important issues; the report explicitly records the performance regression.
