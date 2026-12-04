# Architecture Foundation Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this accepted architecture task by task.

**Goal:** Turn the reviewed architecture into an enforced, runnable and tested foundation.

**Architecture:** One backend artifact, separate API/worker processes, seven business modules with closed internals, transactional PostgreSQL jobs.

**Tech Stack:** Java 21, Spring Boot 4.2, Spring Modulith 2.2, PostgreSQL 17, Redis 7, React/Vite, Docker Compose.

**Spec:** `docs/architecture/foundation.md`, accepted user review in this conversation.

## Global Constraints

- Preserve `/api/v1/health`; no new business HTTP endpoints.
- No duplicated worker business model and no fictional completed domain features.
- Enqueue participates in an existing transaction; handlers execute outside claim transactions.
- Tests and deployment use PostgreSQL 17 and Redis 7.
- Existing local containers/data must remain untouched during isolated smoke tests.

## Review Focus

- Worker activated alongside API: reject conflicting profiles and prevent API polling.
- Crash after claim or after an external effect: reclaim safely, reject stale completion, document at-least-once delivery.
- Duplicate and concurrent submissions: one durable record per type/deduplication key.
- Missing production configuration: fail startup instead of silently using local credentials.
- Container routing/readiness: test both replicas and the seeded worker job on an isolated Compose project.

### Task 1: Module boundaries and runtime profiles

Files: backend `pom.xml`, module `package-info.java` files, shared internal configuration, runtime YAML, architecture/runtime tests.

Interfaces: public module root packages; runtime profiles `api` and `worker`; host infrastructure profile `local`, container environment `prod`.

- [x] Write architecture test asserting all seven business modules exist and `ApplicationModules.verify()` succeeds; observe missing-module failure.
- [x] Add module declarations/dependency policy, close shared internals, conditional web configuration and runtime profiles.
- [x] Align Testcontainers images, test explicit local/test configuration and conflicting runtime profiles.
- [x] Run backend verification; record evidence.

### Task 2: Transactional job queue and worker

Files: `jobs/JobQueue.java`, `JobRequest.java`, `JobHandler.java`, `JobExecution.java`, `jobs/internal/*`, `V2__create_job_queue.sql`, PostgreSQL integration tests.

Interfaces: `UUID JobQueue.enqueue(JobRequest request)` (mandatory transaction); `String JobHandler.type()` and `void handle(JobExecution execution) throws Exception`.

- [x] Write failing tests for enqueue transaction/rollback/deduplication, concurrent claims, retry exhaustion, lease recovery and stale fencing.
- [x] Add migration, JDBC implementation and worker-only scheduler/heartbeat/handler dispatch.
- [x] Add a no-op sample handler, runtime isolation tests and heartbeat verification.
- [x] Run all backend tests and package successfully.

### Task 3: Reproducible local runtime and CI

Files: backend/frontend Dockerfiles and dockerignore files, Nginx config, Compose, sample seed SQL, `.env.example`, CI and README.

Interfaces: `/api/v1/health` and Actuator probes, `foundation.noop` seed job, `docker compose --profile tools run --rm seed`.

- [x] Add non-root backend image, static frontend/proxy image, two API containers and worker; use health-gated startup and resource limits.
- [x] Remove redundant CI database services because integration tests own Testcontainers.
- [x] Build/lint frontend, verify backend, validate Compose and run an isolated full-stack smoke test including seed dispatch and both replicas.
- [x] Update README and architecture evidence; independent review and fix material findings.

## Execution ledger

Base: `db44cfe`. Existing isolated feature worktree is reused. Native execution is chosen because the tasks share runtime and queue contracts. The user's explicit request to apply the reviewed architecture authorizes implementation; no second approval is required.

Builder check: nothing important left. Task 1/2 verification: backend clean verify passed 13 tests. Task 3: frontend and Docker builds passed; Compose, private routing, seed dispatch and DNS recovery verified. Independent review found stale upstream DNS; reproduced red, fixed, verified green and re-reviewed. See docs/architecture/verification.md.
