# Foundation API and operations

This branch continues Phase 02 of the [user-supplied roadmap](../../roadmap.md). The user has requested implementation of the next part; routine implementation choices below are the builder's choices. The previous architecture plan completed a narrower slice, not all Phase 02 criteria.

## Deliverable

1. Preserve `GET /api/v1/health` and its body. Publish a static, versioned OpenAPI 3.1 JSON contract at `GET /api/v1/openapi.json`, owned in backend resources and reused by Postman. Document implemented operations only; business contracts belong to later module work.
2. English RFC 9457 error bodies with `type`, `title`, `status`, `detail`, `instance`, stable `code` and `requestId`. MVC, security (including CSRF), unexpected exceptions and servlet error dispatch use the same representation. Error responses are `application/problem+json`, `Cache-Control: no-store`. Never echo exception messages, query values, tokens, credentials or rejected validation values.
3. Bound incoming `X-Request-ID` to 1–64 ASCII letters/digits/dot/underscore/hyphen; replace absent/invalid IDs with UUIDs. Return the selected ID, propagate it through MDC and errors, and clean MDC after requests including failures. Log method, normalized route, status and elapsed milliseconds; never raw request bodies, query strings or authentication headers. Enable Spring Boot structured JSON logging for API and worker.
4. Expose Prometheus metrics only on a separate management listener (9091), not the application listener or host publication. Health remains on the management listener; the public health controller stays on 8080. Nginx rejects all `/actuator` paths, including attempts through `/api/`. Keep the worker non-web. Local Prometheus scrapes both APIs; loopback-only Grafana loads a provisioned datasource/dashboard. Configure bounded retention/resources.
5. Add CI secret scans and dependency/image vulnerability gates with reports. Fixed High/Critical findings fail the build; report findings without known fixes as well. No broad vulnerability suppressions, unpinned scanner downloads or `continue-on-error` gates. Runtime scan results and remote CI are separate evidence.
6. Save runnable Postman regression requests for health, request IDs, security errors, static contract and blocked operations paths. Tests run against the real local stack, not a mock.

## Boundaries

Do not claim Identity, all Phase 01 design, sample domain/video data or full Phase 02 acceptance. Persist the roadmap and remaining gates so the next session does not infer completion from this branch. Existing module, queue, transaction, profile and isolation policies continue unchanged. Keep existing local containers/data untouched; use an isolated Compose project and alternative ports for verification.

## Verification

- MVC/security tests cover response shape, malformed/missing request IDs, MDC cleanup, sanitized 400/401/403/404/405/406/415/500 errors and static contract retrieval. Tests use only test-scoped fixture endpoints.
- A real server integration test proves Prometheus is reachable on management and absent from the application listener; worker runtime test proves it remains non-web.
- Backend full verification, frontend lint/build and Compose configuration validation.
- Isolated stack smoke: both APIs healthy, sample job succeeds, Prometheus has two healthy API targets, Grafana dashboard available, public management paths blocked, JSON request logs parse and carry the response request ID.
- Run scanners locally when available; report network/tool restrictions as limitations, not passing scans.

## References checked during implementation

- [Spring error responses](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-rest-exceptions.html)
- [Spring Boot structured logging](https://docs.spring.io/spring-boot/reference/features/logging.html)
- [Separate management listener](https://docs.spring.io/spring-boot/reference/actuator/monitoring.html)
- [Prometheus Docker deployment](https://prometheus.io/docs/prometheus/latest/installation/)
- [Grafana provisioning](https://grafana.com/docs/grafana/latest/administration/provisioning/)
