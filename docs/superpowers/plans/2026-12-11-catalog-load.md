# Two-API Catalog Load Verification Plan

> Use superpowers:executing-plans inline, then one independent read-only review.

**Goal:** Execute the user's approved 1,000-request Catalog measurement through two actual APIs; report payload fills, revision SQL, errors and latency without changing application behavior.
**Architecture:** Disposable Compose PostgreSQL 17 with pg_stat_statements, Redis 7, two JVM containers running the existing JAR and a noncaching Nginx proxy. A Java 21 virtual-thread generator sends a fixed number of requests. A Python standard-library harness owns setup, measurement and teardown.
**Scope/spec:** The preceding chat approved this measurement. Use the existing 97ba0e7 JAR; record its SHA-256, git state, images, resources, dataset and generator placement. All ports loopback. No provider calls, production tuning, new application dependencies, push, merge or publication.

## Decisions and acceptance

- Seed 1,000 movies, 50 genres and memberships; freeze writes during measurement. Use public movie pages and genre pages, each with limit 20.
- Run a small wiring check, then 1,000-request cold and warm movie bursts at concurrency 1,000, a cold genre burst and a lower-concurrency warm control. Count exactly 1,000 attempts, no explicit retries, and record dispatch skew as well as end-to-end latency.
- Disable Nginx upstream retries and caching; record the upstream on every response and retain access logs with request IDs. Verify traffic reaches both API processes.
- Snapshot summed per-API cache metrics and query statistics immediately around each load window. Count PostgreSQL revision queries, movie page queries, genre hydration and genre-page queries separately; save every observed SQL fingerprint/call count.
- Report p95 for all attempts and successful attempts, status distribution, malformed responses, transport failures, 503 rate, wall time and achieved RPS. A fast error is never called a success. Cross-check response counts against proxy logs.
- A burst starts with a cold key; do not claim every request was itself a cache miss. A movie fill currently executes two payload SQL statements, so distinguish one fill from one total SQL query.
- Measurement completion is distinct from target success. Retain failed performance verdicts; do not tune the application or weaken thresholds to obtain a green result. Same-host generation and Docker Desktop are not representative production acceptance.

## Task 1: Measurement tools

Files: `tests/performance/CatalogLoad.java`, `tests/performance/catalog_load.py`, `tests/performance/test_catalog_load.py`.

- [x] Write failing unit checks for percentile/status calculations, response-count/proxy reconciliation and strict stampede verdicts; run them RED.
- [x] Implement finite virtual-thread HTTP generator, complete CSV capture, validated statistics and deterministic verdicts. Run unit checks GREEN and Java compile.

## Task 2: Isolated runtime and actual load

Files: same Python harness; generated Compose/proxy manifests and evidence under ignored `.artifacts/catalog-load/<run>/`.

- [x] Start owned services with bounded resources; start APIs sequentially; assert readiness, fixture content and balanced proxy wiring. Compile the existing source to a JAR only if the current JAR cannot be verified against the approved source.
- [x] Execute baseline and four 1,000-request scenarios, retaining raw rows, PostgreSQL snapshots, per-API metrics, proxy logs and summary JSON even when target thresholds fail.
- [x] Confirm cleanup removes only this unique Compose project. Script exits nonzero for broken measurement; optional strict acceptance exits nonzero when measured targets fail.

## Task 3: Evidence and review

- [x] Independent read-only review of count integrity, measurement boundaries and resource ownership; fix important findings and rerun affected checks.
- [x] Commit a human-readable measured report plus reproduction instructions; update roadmap with measured scope and remaining acceptance.
- [x] Verify unit suite/Java compilation/script syntax, inspect diff and commit locally. No full backend rerun unless application code changes.

Outcome: measurement complete, performance targets failed. Seven unit checks, Java compile, Python syntax and real workload execution passed. Both completed load runs retained; final diagnostic backlog did not remove connection losses. Report: `docs/performance/catalog-load-2026-12-11.md`. Application source unchanged; source commit 97ba0e7; no backend suite rerun required for test-tool-only changes. Independent review findings were fixed and rechecked. Owned Compose projects removed.
