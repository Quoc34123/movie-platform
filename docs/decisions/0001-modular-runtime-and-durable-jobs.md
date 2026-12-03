# ADR 0001: Modular runtime and durable jobs

Status: accepted for the foundation, following the architecture review.

## Decision

Keep a modular monolith with seven business packages and a small public interface per module. Enforce package boundaries with Spring Modulith. Build one backend artifact and run API and worker in separate processes using explicit profiles. PostgreSQL owns durable jobs; enqueue joins the business transaction and workers use leases, heartbeats and claim fencing. Testcontainers uses the same PostgreSQL/Redis major versions as Compose.

## Alternatives

1. Separate microservices and a message broker: adds network transactions and operations beyond the single-host scope.
2. Independent worker implementation sharing only DTOs: risks duplicated business rules and prevents local atomic facade calls.
3. In-memory Spring async events: cannot preserve pending work through a process crash.

## Consequences

API and worker deploy the same code version. Public facades may share a PostgreSQL transaction without HTTP. Queue delivery is at least once; business handlers must be idempotent. No business entities are moved into a global shared model. Long tasks must heartbeat and gate output publication. A future split into separate artifacts must preserve the same module contracts and tests.

## Revisit when

Independent release cadence becomes necessary, queue traffic demonstrably harms transactional workloads, or transcoding exceeds the host's resource budget. First measure and move the worker to a separate host; a move to microservices is not automatic.

Private media and Redis failure policies are specified in [the architecture](../architecture/foundation.md). Their business implementations remain phase-specific acceptance gates.
