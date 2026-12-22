# Phase 08 Production and Handover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Prepare a reproducible single-host production deployment and honest handover without claiming unavailable external evidence.

**Architecture:** Retain the modular monolith, two API processes, worker, PostgreSQL, Redis and private media gateway. Add an HTTPS edge and operational artifacts around the existing Compose topology. Deployment needs a real domain, host and off-host backup destination; these are external acceptance gates.

**Tech Stack:** Docker Compose, Nginx, Bash, PostgreSQL 17, Prometheus, k6, GitHub Actions.

**Spec:** `docs/roadmap.md`, Phase 08.

## Global Constraints

- Target host: 4 CPU / 8 GB RAM. No Kubernetes, microservices, real payments or DRM claims.
- Keep private management endpoints and private originals inaccessible from the public proxy.
- Treat existing API 503 and Phase 07 load failures as production blockers.
- Preserve unrelated working-tree changes.

## Review Focus

- Invalid development secrets must fail deployment preflight.
- Backup upload failure must leave a local backup and a nonzero exit status.
- Restore must target a separate database and never overwrite the live one.
- Public HTTP must redirect to HTTPS without exposing Actuator.
- Load testing must require an explicit external target and record the exact scenario.

---

### Task 1: HTTPS and release gate

**Files:** Create `infrastructure/nginx/production.conf.template`, `compose.production.yml`, `scripts/production/preflight.py`, `.env.production.example`, `.github/workflows/deploy-production.yml`; modify `.gitignore`.

- [x] Add an HTTPS configuration preserving API/media routing and private management paths.
- [x] Add a Compose overlay binding only 80/443 publicly and requiring mounted certificate files.
- [x] Add a preflight that rejects fixture secrets, insecure cookies, missing domain/certs and failed endpoint checks.
- [x] Validate rendered Compose and Nginx syntax with temporary local fixtures.

### Task 2: Backup, restore and alerts

**Files:** Create `scripts/production/backup_postgres.py`, `scripts/production/restore_drill.py`, `infrastructure/prometheus/production-alerts.yml`, `infrastructure/systemd/movie-platform-backup.service`, `infrastructure/systemd/movie-platform-backup.timer`; modify `docker-compose.yml`, `infrastructure/prometheus/prometheus.yml`.

- [x] Add nightly pg_dump upload to an explicit off-host S3-compatible endpoint with seven-day retention enforcement.
- [x] Add an isolated restore drill that never targets the live database.
- [x] Add API availability, 5xx, latency, resource and backup-age alert rules.
- [x] Validate shell syntax, Prometheus rules and a local restore drill if resources permit.

### Task 3: Load evidence and handover

**Files:** Create `tests/performance/production-smoke.js`, `docs/production/handover.md`; modify `README.md`, `docs/roadmap.md`, `.github/workflows/ci.yml`.

- [x] Add an external k6 scenario with fixed parameters and JSON output instructions.
- [x] Document setup, sandbox limits, credits, backup/restore, rollback, Cloudflare bypass, cost and scale estimates.
- [x] Add CI validation for production configuration without deploying.
- [x] Record completed local checks and external acceptance gaps; check docs and diff for errors.

**Execution result:** Local package complete. External Phase 08 acceptance remains open until host, domain, off-host backup, alerts and load evidence exist.
