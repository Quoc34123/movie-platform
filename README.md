# Movie Streaming Platform

A full-stack movie streaming platform built with React, TypeScript, Spring Boot, PostgreSQL, and Redis.

## Project Status

Under development — Project Foundation.

## Architecture

The platform follows a Modular Monolith architecture with a separate background worker.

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

### Start Infrastructure

```powershell
Copy-Item .env.example .env
docker compose up -d
```

### Start Backend

```powershell
cd backend
.\mvnw.cmd spring-boot:run
```

### Start Frontend

```powershell
cd frontend
npm ci
npm run dev
```

### Local Services

| Service | URL |
|---|---|
| Frontend | http://localhost:5173 |
| Backend | http://localhost:8080 |
| Health Check | http://localhost:8080/actuator/health |
| MinIO | http://localhost:9001 |
| Mailpit | http://localhost:8025 |

## Documentation

Architecture decisions, database design, API contracts, and performance reports will be maintained in the `docs/` directory.

## Content and Credits

The platform will use legally permitted video content only. Movie metadata and sample content credits will be documented before public release.

Payments will operate in sandbox mode only.
