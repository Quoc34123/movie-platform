# Catalog resilience — proposed next roadmap slice

Status: scope approved by the user with “Cứ làm theo plan đã đề ra trước đó”. Implementation complete; measured scope and remaining acceptance are recorded in [verification](../../architecture/catalog-resilience-verification.md).

## Intent and current behavior

Continue Phase 07's first item after the completed account-deletion plan.
Keep the existing Java/Spring/PostgreSQL/Redis modular monolith and its
public Catalog API. Avoid new dependencies and new endpoints or payload changes.
Document safe 503 overload responses in the existing OpenAPI contract.

`CatalogPublicCache` currently reads the PostgreSQL revision on every request
and again before returning a cache hit. Concurrent misses independently call
the data supplier. Redis failures fall through to PostgreSQL without a local
concurrency bound. `CatalogTmdbClient` has connection/response/body limits,
but no breaker or status-aware retry guidance. Durable jobs already own retries.

The following defaults are proposed engineering choices, not prior user decisions.

## Scope

1. Coordinate same-key cache fills across both API processes.
2. Bound database fallback during Redis failure and avoid serving stale fills.
3. Add worker-local TMDB circuit breaking and bounded jittered retry scheduling.
4. Document counters, failure behavior and reproducible acceptance commands.

Exclude playback/progress buffering, device-limit changes, deployment and
claims that Phase 07 is accepted. Keep sandbox Billing and Identity unchanged.

## Cache coordination

Retain revision-qualified keys, public DTO validation, negative caching and
current positive/negative TTL jitter. Transactional callers bypass Redis.

Use a Redis lease per full cache key, acquired atomically with a random owner
token and a finite expiry. A winner rechecks the cached value after acquiring
the lease, then loads. Publication and release must compare the owner token;
an expired/replaced owner cannot publish or remove another owner's lease.
Use atomic Redis operations for these comparisons. Never cache supplier errors
except the existing public 404 negative entry.

Waiters poll for a cached result with jitter and a bounded deadline. They may
take over only after winning the lease, and recheck the revision on retry.
On wait exhaustion use the shared safe 503 SERVICE_UNAVAILABLE error format;
do not independently load and recreate the stampede. If serialization or Redis
publication fails, serve the winner's database result and release safely;
waiters may need a new fill rather than receiving that unshared result.

Recheck the PostgreSQL revision before publishing/returning a loaded result.
Retry a changed revision within the request deadline; return unavailable if
continuous writes exhaust that budget. This does not promise linearizability
after the final revision check or override the existing 60-second client cache.

Redis outage uses a process-local semaphore around authoritative supplier loads,
with bounded waiting and safe unavailable responses when capacity is exhausted.
Two API instances therefore each contribute their configured fallback limit.
Revision-query traffic must also have an explicit local concurrency bound.
Do not hold database transactions/connections while polling or waiting for Redis.

Initial proposed settings: 10-second lease, 2-second waiter budget, 25–75 ms
poll jitter, 8 supplier permits per API, 100 ms fallback admission wait.
Use 16 revision-query permits per API, a 3-second total coordination budget,
and a 1-second database statement timeout on cache-path revision/supplier SQL.
Use a dedicated revision JdbcTemplate with a one-second statement timeout, and
a short read-only supplier transaction with a one-second timeout. Do not wrap
Redis cache hits/waits in a database transaction. The lease bounds ownership, not an absolute execution
guarantee during process pauses; stale owners remain fenced. No lease renewal
in this slice. A request deadline prevents new work after expiry; existing
synchronous I/O may complete later within its configured client timeout.

## TMDB resilience

Keep durable job retries as the single retry owner; no HTTP retry/sleep loop
inside `fetch`. Classify timeout/network/429/5xx as transient. Bound and honor
valid Retry-After guidance in scheduling. Do not log tokens or response bodies.
Invalid payloads, 401/403/404 and missing configuration preserve existing movie
data and report a safe classified failure; they do not count as provider outages.

A worker-local, thread-safe breaker opens after five consecutive transient
failures for 30 seconds. Only one half-open probe proceeds after that period;
success closes it and transient failure reopens it. Requests already in flight
must not let stale success/failure callbacks override a newer breaker generation.
An actual nontransient provider response resets consecutive transient failures
and closes a half-open probe, while the affected job still fails safely.
Local validation/configuration failures occur before probe admission and do not
change breaker state.
Restart resets the breaker; it is not a distributed provider quota guarantee.

Extend the root jobs contract with typed retry and defer signals. Ordinary
exceptions retain the existing fixed-delay behavior for other handlers. A retry
signal consumes the current attempt and schedules capped exponential jitter
(base 2 seconds, cap 5 minutes), with valid Retry-After as a lower bound capped
at 15 minutes. A breaker-open defer schedules at the next probe time with jitter;
its fenced store transition returns the claimed attempt, including a final
attempt, and never records success. Retain claim-token/lease fencing and bounded
actual provider attempts. Breaker deferrals remain recoverable during outages;
operator visibility must distinguish them from completed work. Verify other job
types because this extends the shared worker failure path.

## Acceptance and limitations

The roadmap's one-query target means one authoritative Catalog payload load for
1,000 requests sharing a cold key and revision, across both APIs, while Redis
and the database are healthy and the lease remains valid. Revision SQL is
measured separately and must be disclosed: this design does not claim a single
total SQL query for those requests.

Verify cold positive/negative keys, invalid cached JSON, concurrent invalidation,
owner crash/expiry, stale publication/release, Redis outage/recovery, fallback
capacity and TMDB breaker/retry transitions. Measure payload loads and revision
queries separately. Preserve existing last-good-data and generation fencing.

Earlier slice plans record a no-tests session constraint. That earlier session
instruction is not present in this turn; settle verification scope explicitly in
the implementation plan instead of treating copied prose as a new developer rule.
Do not mark the roadmap complete from compilation, lint or review alone.

## Draft review

Read-only builder review found no question requiring user-specific product
knowledge. It identified attempt accounting for breaker skips and missing
deadline/concurrency values; the engineering choices above settle both.
The user subsequently approved proceeding with the established plan.
