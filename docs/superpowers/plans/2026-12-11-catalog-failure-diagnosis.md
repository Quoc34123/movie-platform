# Catalog failure classification and diagnosis

Continue systematic debugging from the CPU quota report. Execute inline in the
existing isolated feature worktree. User approved continuing this next step.

Design: add bounded `movie.catalog.cache.failure{stage,cause}` counters alongside
the legacy cache events. Stage/cause values come from enums, never request keys,
exception messages, SQL or payloads. Traverse a bounded cause chain, preferring
timeout over a connection wrapper. Cover read/acquire, publish, release, revision
and payload admission/database failures, coordination wait and fallback deadline.
Preserve all current exceptions, return values, deadlines, permits, authoritative
revision checks and legacy event semantics. Release failures become separately
observable without being added to the legacy Redis-unavailable count.

- [x] Write and run failing metric behavior checks, implement instrumentation,
  then run focused tests and the full backend verify/package suite.
- [x] Extend saved load metric parsing with stage/cause deltas; test parsing.
- [x] Run the existing four Docker-generator workloads with fixed one-CPU APIs
  and unchanged dependency resources. Record the new JAR hash and all raw evidence.
- [x] Identify observed Redis cause/admission stages, preserve failed acceptance,
  document findings and next justified action. Obtain independent read-only review,
  verify owned cleanup and commit locally. No push, deployment or API contract change.

This step adds observability; it is not a performance fix and changes the JAR.
Do not treat latency differences versus older uninstrumented runs as a controlled
speedup. No additional timeout/quota/cache-behavior tuning is part of this step.

Outcome: `20261211-143116-7ce5e0` completed 4,000 measured attempts plus 20 wiring
requests, all delivered through both APIs. Revision admission accounts for
2,479/2,580 observed HTTP503 responses; all 882 Redis access events classified as
timeouts (846 read, 35 acquire, one publish). Redis server error/rejection/eviction
counters did not grow. Performance acceptance remains failed. Report and matching
JSON: `docs/performance/catalog-failure-2026-12-11.md`.

Verification: initial 19 cache tests had four missing-counter failures, then passed.
Independent review found a JDBC transaction-wrapper classification gap; a lightweight
regression failed before standard JDBC connection exceptions were recognized,
with deeper timeout precedence retained. Preliminary full verify was interrupted
to include that fix. Final full verify/package: 216 discovered, 206 successful,
ten existing gated skips, zero failures/errors. Eleven harness tests passed with
the real Docker lifecycle check enabled. All terminal-stage sums match HTTP503,
and detailed Redis totals preserve legacy counter semantics. Owned project
containers/network removed; source/JAR fingerprints retained. No push/deployment.

Ruling: include nonmutating Redis INFO all snapshots outside HTTP timing to compare
server-side observations with client timeout categories. They are cumulative
statistics, include observer boundary effects, and do not prove server downtime
absence or a one-to-one match to client commands.
