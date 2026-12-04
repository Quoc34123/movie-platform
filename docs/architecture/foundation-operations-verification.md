# Foundation API and operations verification — 2026-12-04

Scope: the [Phase 02 API/operations slice](../superpowers/specs/2026-12-04-foundation-operations-design.md) on `feature/next-phase`. This does not implement or accept Identity, all fourteen ADRs, ERD, business contracts, sample domain/video seed or production operations.

## Commands and evidence

- Final `backend/mvnw.cmd -B clean verify` on the completed tree: **25 tests, zero failures/errors/skips**, BUILD SUCCESS, exit zero (2026-12-04 10:50 +07:00). This includes the review-added negotiation test and the final `local,api` management configuration.
- Baseline `backend/mvnw.cmd -B verify`: **13 tests, zero failures/errors/skips**, BUILD SUCCESS before changes.
- API RED: nine new tests failed on absent correlation headers, inconsistent security/MVC errors, absent contract and uncaught server exception. Initial GREEN: **9/9 passed**. Extended fallback test reproduced `/error` instead of the original request instance; it passed after the original servlet error URI was used. Full API slice: **10/10 passed** in the first full verification run.
- The real-server metrics test initially failed because Spring Boot test auto-configuration disables exporting registries. Local Spring Boot 4.2 source confirmed `@AutoConfigureMetrics` is the explicit test opt-in; production security was not weakened to satisfy the test.
- `frontend`: `npm run lint` and `npm run build` passed (76 modules transformed).
- `docker compose --env-file .env.example config --quiet`: passed. `promtool check config /etc/prometheus/prometheus.yml` using Prometheus v3.16.0: passed.
- `postman collection lint postman/collections/foundation -f warning`: seven requests, zero errors/warnings. Environment lint: zero issues. OpenAPI `--issueType=syntax --no-report-events`: no issues. Governance lint is not available signed out; organization-wide consumer discovery was skipped for the same reason.
- Gitleaks v8.30.1 source scan: no leaks. Trivy initially received HTTP 429/Retry-After 1800 while remotely resolving a Maven BOM. The final scan design checks the frontend lockfile and packaged backend image instead; it does not bypass vulnerability gates.

- `backend/mvnw.cmd -B verify` after metrics test configuration: **24 tests, zero failures/errors/skips**, BUILD SUCCESS. After review, duplicate test dependencies were removed and malformed/incompatible `Accept` regression coverage added; `-Dtest=ApiInfrastructureTests test`: **11/11 passed**, with no production-code change after the full run.
- Postman workspace lint exposed the CLI's requirement for a real cloud `workspace.id`, even for local-only artifacts. The generated unbound placeholder manifest was removed rather than committing an invalid or fictional ID; collection, environment and syntax lint remain the applicable checks.
- The first healthy-stack run stopped before HTTP assertions because Postman CLI's optional `--output` YAML export requires sign-in. Removing that option enabled the signed-out local runner; console assertions remain captured in `postman.log`, and nonzero exits still fail the smoke script. An unreachable-target probe confirmed that the runner executes requests without account access.
- Final host-development management verification with `local,api`: **1/1 passed**, including real management/Prometheus HTTP requests and denial on the application listener. The local management listener is bound to `127.0.0.1`.
- `tests/resilience/Test-ProxyDns.ps1` with the updated Nginx configuration: passed; both upstream IPs changed without restarting Nginx.
- Final `Test-SecurityScans.ps1 -IncludeImages`: passed. Gitleaks found no leaks; Trivy reported zero findings in the frontend lockfile (including development dependencies) and both packaged runtime images with the downloaded database snapshot.
- The image gates first failed on nine fixed High findings in the backend OS packages and multiple frontend OS/Nginx findings. Updating Alpine packages cleared the backend and most frontend findings; nineteen Nginx findings remained because the old image pinned its APK versions. Moving to upstream's maintained `nginx/nginx-unprivileged:1.30.8-alpine3.24` and rebuilding cleared the remaining gate. No finding was suppressed. Both runtime images still run as non-root.
- The first Java vulnerability database download was 963.84 MiB and exceeded the scanner's original default timeout. The script now permits twenty minutes and disables progress-bar output; a scanner/download failure still fails the gate.

## Local startup observations

The Windows host has 7.7 GB total RAM; a measurement during concurrent verification showed about 35 MB available, while Docker has about 3.7 GB. Concurrent image DB download/unpacking, Testcontainers and the full stack caused heavy startup delays; these are not representative production performance results. Earlier smoke attempts exceeded API startup health deadlines and were cleaned up, including their project volumes. Run heavy verification commands sequentially on this machine.

The initial Prometheus `promtool` health probe repeatedly exceeded its three-second process timeout under its 0.25 CPU limit, although the server was ready. A direct `wget` HTTP probe succeeded and replaced it; subsequent Prometheus health checks passed. API health checks now permit a 360-second cold start and the isolated smoke waits up to 480 seconds.

A minimal network reproduction showed that this Docker Desktop does not publish host ports for a container attached only to an `internal: true` network: Prometheus was healthy inside the container, `docker port` reported no published port, and the host could not connect. The same container on a regular bridge returned HTTP 200 from the host. Monitoring therefore uses a separate bridge with loopback-only UI publication; API management ports remain unpublished. Temporary probe resources were removed.

Grafana's first reachable-network run exceeded the dashboard wait while still initializing its API server, without an OOM or restart. Its original 192 MB/0.25 CPU quota was below the [upstream evaluation minimum of 512 MB/one core](https://grafana.com/docs/grafana/latest/setup-grafana/installation/). The local service now uses that minimum and an HTTP health check, so Compose waits for the server before dashboard assertions. Production monitoring sizing remains unmeasured.

Final isolated runtime `movie-ops-e4ea97b6ad`: **passed**, exit zero, using the two scanned runtime images. Seven real Postman requests executed eight assertions with zero failures. All six management path variants returned 404; the worker completed the seeded job; both API scrape targets were `up`; the provisioned Grafana dashboard was retrieved; one JSON request log matched the response request ID and no test query token leaked. The script then removed its containers, volumes and networks; project-label queries confirmed zero remaining resources. Existing developer stack resources were untouched. This is functional smoke evidence, not a latency/load benchmark.

The raw-path test also reproduced a Windows installation with two `curl.exe` matches. Selecting the first application match fixed command invocation; the complete final run above verified the actual path checks.

## Reproduction

```powershell
cd backend
.\mvnw.cmd -B clean verify
cd ..
.\tests\resilience\Test-FoundationOperations.ps1
docker build -t movie-platform-backend:ci backend
docker build -t movie-platform-web:ci frontend
.\tests\security\Test-SecurityScans.ps1 -IncludeImages
```

Runtime evidence is under `.artifacts/foundation-operations/`; scanner reports under `.artifacts/security/`. CI retains these as artifacts for seven days. Do not commit generated raw logs/reports or test monitoring credentials.

## Limits

The dashboard is a foundation view, not alerting/SLO evidence. Worker business/queue instrumentation, legal sample movie/video data, production TLS/secrets/deployment, restore and load tests remain upcoming. CI configuration has been changed locally; a remote GitHub Actions result requires a push/PR and is not claimed here. Read the [roadmap](../roadmap.md) before moving to Phase 03.

The static OpenAPI source must be updated together with endpoint changes and saved assertions. Signed-out Postman checks do not establish organization-wide consumer compatibility. Java dependency scanning covers the packaged runtime JAR and operating system, not build-only Maven plugins. Disabling the unused generated user means Phase 03 must provide its actual authentication provider. Monitoring containers use an ordinary separate bridge; outbound network isolation is not claimed.

## Checked upstream references

Implementation uses [Spring's RFC 9457 support](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-rest-exceptions.html), [Boot structured logging](https://docs.spring.io/spring-boot/reference/features/logging.html), [management listener isolation](https://docs.spring.io/spring-boot/reference/actuator/monitoring.html), [Prometheus container guidance](https://prometheus.io/docs/prometheus/latest/installation/) and [Grafana provisioning](https://grafana.com/docs/grafana/latest/administration/provisioning/). Image tags were checked against upstream release metadata and scanner image digests were resolved locally on 2026-12-04. These references establish configuration semantics, not this deployment's performance.

[NGINX upstream's image repository](https://github.com/nginx/docker-nginx-unprivileged) documents the registry move from `nginxinc` to `nginx` for maintained releases. The proxy DNS regression test uses the same new base image as the frontend runtime.
