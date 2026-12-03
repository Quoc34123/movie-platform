# Movie Streaming Platform

A full-stack movie streaming platform built with React, TypeScript, Spring Boot, PostgreSQL, and Redis.

## Project Status

Under development — architecture foundation. Business modules are declared and checked; authentication, payments and video processing remain upcoming work.

## Architecture

The platform follows a Modular Monolith architecture with a separate background worker.

One Java artifact runs as two API processes and a non-web worker. Each module exposes only its root-package contracts; controllers, entities and repositories are internal. Spring Modulith checks these rules in CI. PostgreSQL jobs join the caller's transaction and use bounded retries, leases and heartbeat renewal.

Read the [architecture and failure policies](docs/architecture/foundation.md), [ADR 0001](docs/decisions/0001-modular-runtime-and-durable-jobs.md), [verification evidence](docs/architecture/verification.md) and [worker guide](worker/README.md).

Business modules:

- Identity
- Billing
- Catalog
- Search
- Media
- Playback
- Activity

## Technology Stack

- Frontend: React, TypeScript, Vite
- Backend: Java 21, Spring Boot, Maven
- Database: PostgreSQL, Flyway
- Cache: Redis
- Video: FFmpeg, HLS
- Storage: Cloudflare R2, MinIO
- Infrastructure: Docker Compose, Nginx
- CI/CD: GitHub Actions

## Getting Started

### Prerequisites

- Java 21
- Node.js LTS
- Docker Desktop
- Git

### Start the Complete Local Stack

```powershell
Copy-Item .env.example .env
docker compose up -d --build --wait
```

Open http://localhost:8080. Nginx serves the frontend and balances `/api/` across two backend containers. Actuator routes are internal and blocked at the public proxy. All published local service ports bind to loopback. These files are a local stack, not a production deployment with TLS or production credentials.

Seed and process a repeatable sample job:

```powershell
docker compose --profile tools run --rm seed
docker compose logs worker
docker compose exec postgres psql -U movie_user -d movie_platform -c "SELECT type, status, attempts FROM platform_jobs;"
```

The seed uses a side-effect-free `foundation.noop` handler. It is not sample movie/account data. Running it repeatedly creates one job.

If infrastructure is already running and you prefer host development, start only dependencies with `docker compose up -d postgres redis minio mailpit`, then use the commands below. Avoid running a containerized and host application on the same HTTP port; `.env.example` lists configurable host ports.

### Start Backend

```powershell
cd backend
.\mvnw.cmd spring-boot:run "-Dspring-boot.run.profiles=local,api"
```

To run a worker on the host, use `spring-boot:run "-Dspring-boot.run.profiles=local,worker"`. Never activate `api` and `worker` together. The `prod` profile requires `DATABASE_URL`, `DATABASE_USER`, `DATABASE_PASSWORD` and `REDIS_HOST`; local credentials are only in the explicit `local` profile. A bare backend startup has no database fallback.

### Start Frontend

```powershell
cd frontend
npm ci
npm run dev
```

### Local Services

| Service | URL |
|---|---|
| Full stack frontend and API | http://localhost:8080 |
| Host Vite development | http://localhost:5173 |
| Public API health | http://localhost:8080/api/v1/health |
| MinIO | http://localhost:9001 |
| Mailpit | http://localhost:8025 |

## Documentation

Architecture decisions and policies are in `docs/`. ERD, business OpenAPI contracts, private HLS edge authorization, monitoring, backups and production/load evidence remain to be implemented in their roadmap phases.

## Verification

```powershell
cd backend
.\mvnw.cmd -B clean verify
```

Docker must be running for integration tests. Testcontainers owns isolated PostgreSQL 17 and Redis 7 instances; no prestarted test database is required. Tests cover module boundaries, API/worker isolation, transactional enqueue rollback, concurrent deduplication/claiming, lease renewal/recovery, stale claim rejection and retry exhaustion.

```powershell
cd frontend
npm ci
npm run lint
npm run build
```

CI also builds and starts the Compose stack, checks frontend/API/proxy access and verifies sample-job completion. Performance numbers in the project plan are targets, not measured results.

## Content and Credits

The platform will use legally permitted video content only. Movie metadata and sample content credits will be documented before public release.

Payments will operate in sandbox mode only.
