# Catalog transport diagnosis

Continue the failed load measurement with systematic debugging. Application source,
JAR and API/PostgreSQL/Redis/proxy settings remain fixed. No production acceptance,
deployment or remote publication is implied.

- [x] Extend the owned runner with a Docker-network generator and test evidence-path routing and unsupported placements.
- [x] Run paired host/Docker/Docker/host cold movie bursts (1,000 attempts each), then a Docker concurrency-50 control. Preserve the same fixture between runs and retain full accounting, SQL, cache metrics and resource snapshots.
- [x] Compare transport failures separately from API 503s and payload fills. Record generator JVM/OS/resource differences; do not attribute every difference exclusively to network forwarding.
- [x] Publish a local evidence report, update reproduction guidance, obtain independent read-only review and verify affected checks.

The Docker generator has a 256 MiB heap, a 512 MiB container limit and no CPU quota;
its sleeping container exists during both host and Docker bursts. Generator CPU
and memory compete with services on the same Docker Desktop host. Host Java is
Oracle/Windows; Docker Java is Temurin/Linux. This is a placement comparison with
runtime differences, not an externally generated production capacity test.

Preserve authoritative revision checks and immediate unpublish safety. Diagnose
remaining API/Redis failures in a subsequent controlled experiment after this
transport boundary is measured.

Outcome: `20261211-125036-be31e0` completed 5,000 attempts plus 20 wiring requests.
Host connection failures: 484/539; Docker: zero in both bursts, but 954/945 safe
503s. No performance target accepted. Report:
`docs/performance/catalog-transport-2026-12-11.md` and matching JSON.

Verification: two new path/placement checks failed before implementation, then
nine lightweight tests passed. A real Docker ownership assertion failed after
the measured run revealed profiled-generator teardown omission. Explicit tools
profile fixed teardown; the persistent Docker lifecycle check and full harness
suite passed, ten tests total. Independent review found no critical/important
issues; its minor process-polling and environment-label concerns were corrected.
All project containers/network were confirmed removed. Backend/JAR unchanged.

Ruling: keep the existing isolated `feature/catalog-resilience` worktree and
extend its test harness rather than create another worktree. No shared work is
changed; no production tuning is justified by this placement comparison alone.
