# Catalog Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add transactional admin movie/genre management and public published-movie reads.

**Architecture:** Flyway owns Catalog tables. A Catalog-local JDBC store enforces input and relational rules, and a Catalog controller exposes admin and public endpoints using the existing shared Security/CSRF/problem conventions.

**Tech Stack:** Java 21, Spring Boot 4, PostgreSQL, Flyway, MockMvc/Testcontainers, OpenAPI 3.1, Postman CLI.

**Spec:** [Catalog core design](../specs/2026-12-04-catalog-core-design.md)

## Global Constraints

- PostgreSQL is authoritative; UUID IDs; only Catalog reads its tables.
- English API errors, no secret or raw HTML, public/draft separation.
- Authenticated ADMIN plus CSRF for mutations; anonymous public reads.
- No claim that TMDB, cache-aside, FTS, curated lists or frontend browse are finished.

## Review Focus

- A VIEWER or anonymous caller cannot write Catalog records.
- Draft titles never appear in public list, detail or cursor lookup.
- A failed movie update cannot leave only part of its genre set changed.
- A genre referenced by a movie cannot be deleted.
- Pagination returns each published movie once in stable keyset order.

### Task 1: Contract and migration

**Files:** `backend/src/main/resources/static/api/v1/openapi.json`, `backend/src/main/resources/db/migration/V6__create_catalog.sql`, this spec and plan.

- [x] Define public/admin routes, response schemas and cache/auth behavior in OpenAPI.
- [x] Add Catalog tables, constraints and keyset indexes in Flyway.
- [x] Lint OpenAPI and run migration through integration tests.

### Task 2: Catalog store and API

**Files:** `backend/src/main/java/com/movieplatform/catalog/internal/*`, `backend/src/test/java/com/movieplatform/catalog/internal/*`.

- [x] Write failing integration tests for security, draft visibility, CRUD, reference integrity and pagination.
- [x] Implement Catalog-local JDBC transactions and controllers until tests pass.
- [x] Run focused and full backend verification.

### Task 3: Reusable evidence and handoff

**Files:** `postman/collections/catalog-core/*`, `docs/architecture/catalog-core-verification.md`, `docs/roadmap.md`, `README.md`, CI collection lint.

- [x] Add saved requests/assertions and lint them with Postman CLI.
- [x] Document tests, boundaries and next Phase 04 slice.
- [x] Commit, push and open PR to `develop`; inspect CI.
