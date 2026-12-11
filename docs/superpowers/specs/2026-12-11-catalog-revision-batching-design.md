# Authoritative Catalog revision batching

The failure-classification workload attributed 2,479/2,580 safe 503s to local
revision admission. Reduce duplicate revision queries without weakening visibility
of committed unpublishes. Keep the public HTTP contract, Redis leases/TTL/timeout,
payload admission and physical query timeout unchanged.

Use an in-process batch coordinator around the existing authoritative SELECT.
Each caller registers a fresh request. A caller becomes leader only when no query
is running, seals the current waiting cohort under a monitor, then executes one
SQL query outside that monitor. Later arrivals form the next cohort and cannot
join the running query. The leader completes its cohort, wakes waiters and returns;
another waiting caller can lead the next query. No executor, scheduler, retained
revision value or background lifecycle is introduced.

Freshness argument: every participating call registers before its cohort is
sealed, and sealing precedes execution of the autocommit READ COMMITTED SELECT.
Therefore a write committed before a call begins is visible to that call's shared
observation. A call that starts during an older query must use a later query.
This applies equally to the final validation after fetching a cached/public value.
Existing post-fill checks and revision-key fencing remain unchanged. Do not use
the query result for calls registered after sealing or across transactions;
Catalog's existing transaction-local bypass remains in place.

Bound total registered callers to 1,024 per coordinator. Retain the existing
100 ms admission budget for starting a revision query, plus each caller's overall
deadline while awaiting an already-started query. Only one physical revision query
runs per coordinator (a stricter database concurrency cap than the previous 16).
Expired/failed/interrupted participants must detach without canceling a shared
query for others; errors fan out and later callers can recover. Restore interrupt
status. Never hold the monitor across SQL or metric callbacks. Leader exceptions
must always release query leadership and wake waiters. No completed result is
retained for future reads. The queue can retain at most one sealed cohort plus a
bounded pending cohort while an in-flight query completes.

Expose bounded events `revision_query` (physical attempts) and `revision_shared`
(additional admitted participants sharing a query). Preserve existing rejections
and failure categories; add `revision_wait` for an admitted caller's overall
deadline/interruption so it is distinguishable from queue admission. Database
failure counters describe affected callers; physical attempts are separate.

Validate with controlled-query concurrency tests: shared next cohort, late-reader
freshness, failure recovery, bounded admission, timeout/detachment and interruption.
Then retain real PostgreSQL/Redis stale-fill/unpublish/rollback tests, full backend
verification and the same fixed-resource Docker load. Do not claim performance
acceptance unless measured targets pass. This changes revision scheduling only;
same-key Redis read coalescing is deliberately a separate experiment.
