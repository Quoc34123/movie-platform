# Foundation API and Operations Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task by task.

**Goal:** Complete the API observability and CI security slice of Phase 02 before Identity.

**Architecture:** Preserve the existing modular monolith and non-web worker. Use shared internal web infrastructure, a static OpenAPI source of truth and private management listener, plus provisioned local monitoring.

**Tech Stack:** Existing Java 21/Spring Boot 4.2, Micrometer Prometheus, PostgreSQL 17, Redis 7, Docker Compose, Postman CLI and GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-04-foundation-operations-design.md`; roadmap `docs/roadmap.md`.

## Global Constraints

- Preserve `/api/v1/health`; English errors; no new business endpoints.
- Worker remains non-web; module internals stay closed.
- No secrets, query values or exception detail in API errors/request logs.
- Operational endpoints are not public; local monitoring ports bind loopback.
- Verification uses an isolated Compose project and never modifies existing stack data.
- Track remaining Phase 01/02 gates honestly; no production/performance claims.

## Review Focus

- Anonymous and CSRF rejections happen before MVC; they must still carry sanitized problems/request IDs.
- Malformed headers and failing requests must not inject log data or leak MDC to another request.
- Content negotiation, unsupported methods and fallback error dispatch must not leak Spring/exception details.
- Private management endpoints must stay inaccessible through normal or normalized public paths.
- Security scans must fail on meaningful findings and retain evidence rather than silently allow failures.

### Task 1: Common errors, correlation and API contract

**Files:** `backend/src/main/java/com/movieplatform/shared/internal/web/{ApiProblem,ApiProblems,ApiExceptionHandler,ApiErrorController,RequestIdFilter}.java`, shared `SecurityConfig.java`, `backend/src/main/resources/static/api/v1/openapi.json`, `backend/src/test/java/com/movieplatform/shared/internal/web/ApiInfrastructureTests.java`, backend pom, `postman/collections/foundation/`.

**Interfaces:** Preserve `HealthController.health()`. Produce `ApiProblems.create(HttpServletRequest, int)` and `write(HttpServletRequest, HttpServletResponse, int)` used by security/fallback; `RequestIdFilter.HEADER` and request attribute/MDC key `requestId`.

- [x] Write MVC tests: health body unchanged with generated/valid/replaced IDs; anonymous protected call 401; CSRF 403; authenticated fixture calls for invalid JSON/validation, absent resource, wrong method/media and unexpected failures. Assert problem fields, sanitized detail, no-store and matching response/body IDs. Assert MDC cleared after success/failure and OpenAPI contains the implemented health response.
- [x] Run `backend/mvnw.cmd -B -Dtest=ApiInfrastructureTests test`. Expected: assertion failures for missing request IDs/contract and inconsistent security errors.
- [x] Reuse existing web MVC/security test starters, implement the internal infrastructure and contract, retain CSRF, and add static contract to the public matcher. Use structured Boot logging configuration rather than a custom JSON encoder.
- [x] Save health/error/contract/request-ID/public-management Postman requests with explicit assertions. Signed-out discovery is skipped; preserve local artifacts without publishing.
- [x] Rerun targeted tests and collection lint. Expected: all pass, no invalid collection fields.
- [x] Include this task in the combined foundation API/operations commit.

### Task 2: Private metrics and runnable local monitoring

**Files:** backend pom/runtime YAML/security, `backend/src/test/java/com/movieplatform/ManagementIsolationTests.java`, Compose, Nginx, `.env.example`, `infrastructure/prometheus/`, `infrastructure/grafana/`, `tests/resilience/Test-FoundationOperations.ps1`.

**Interfaces:** API application listener 8080; management listener 9091 (`/actuator/health/**`, `/actuator/prometheus`). Prometheus targets `api-1:9091`, `api-2:9091`; datasource UID `movie-prometheus`; worker has no listener. Public static contract path from Task 1.

- [x] Write real-server Testcontainers test asserting management health and Prometheus scrape work while app listener denies `/actuator/prometheus`. Preserve worker no-web test.
- [x] Run `backend/mvnw.cmd -B -Dtest=ManagementIsolationTests test`. Expected: separate management port/Prometheus assertion fails before configuration.
- [x] Add Prometheus registry, management listener security and scrape config; move Docker healthcheck to 9091. Add bounded Prometheus/Grafana services and provision datasource/dashboard; block public management aliases in Nginx.
- [x] Add isolated operations smoke script: generate temporary Compose override/ports/project, start/build stack, invoke saved Postman requests, assert sample dispatch, two healthy scrape targets, provisioned dashboard and correlated JSON logs; always clean only its project volumes.
- [x] Run backend full verify, Compose validation, monitoring config validation and isolated smoke. Expected: zero test failures; both API targets healthy; public operations denied; no current stack touched.
- [x] Include this task in the combined foundation API/operations commit.

### Task 3: CI security gates and acceptance evidence

**Files:** `.github/workflows/ci.yml`, scanner configuration/scripts as needed, README, `docs/architecture/foundation-operations-verification.md`, `docs/roadmap.md`.

**Interfaces:** Existing CI checks remain required; scanner findings produce artifacts; fixed High/Critical vulnerabilities fail CI. Smoke script from Task 2 is reusable in CI with unique project names.

- [x] Add secret scanning and filesystem/dependency scans; scan both built images in container CI with a fixed scanner version/digest and saved reports. Do not hide failures or make external workspace publishing part of CI.
- [x] Run secret/dependency/image scans locally; inspect exit codes and findings. Fix findings within this branch or explicitly record any external blockers.
- [x] Run frontend lint/build, backend full verify if backend changed since Task 2, Compose/static contract/collection checks and relevant smoke checks. Expected: exit zero for all completed checks; limitations explicitly recorded.
- [x] Update README, roadmap and verification evidence with actual commands/results and outstanding Phase 01/02 criteria. Include this task in the combined foundation API/operations commit.

## Execution ledger

Base: `6df040a`, branch `feature/next-phase`, existing linked worktree. The user supplied the roadmap after requesting execution; implementation proceeds within that authorization without a second approval ceremony. This plan implements the next missing Phase 02 slice, not the entire sixteen-week roadmap.

Execution outcome: all three tasks verified locally. Delivery is one combined commit because API security, management configuration, runtime smoke and image gates were developed and reviewed together. Remote CI and the roadmap acceptance gaps remain explicit in the verification document.
