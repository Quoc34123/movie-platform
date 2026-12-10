# Profile My List Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task by task.

**Goal:** Deliver profile-owned My List and transactional profile deletion cleanup.

**Architecture:** Activity owns persistence, Identity locks ownership and emits synchronous deletion events, Catalog supplies published summaries through a root facade. Existing IdentityClient handles bearer/CSRF/refresh.

**Tech Stack:** Java 21, Spring Boot, PostgreSQL/Flyway, React/TypeScript, Postman v3.

**Spec:** `docs/superpowers/specs/2026-12-10-activity-my-list-design.md`.

**Base:** `32e2534` (merged PR #17); branch `feature/activity-my-list`, existing isolated worktree.

## Global constraints

Root contracts only; no cross-module SQL/FKs; JWT-owned profiles; CSRF for mutations; no-store for every profile response; published summaries only; bounded keyset pages 1..50; 500 entries/profile; English UI/errors. No playback or Continue Watching claims.

## Tasks

1. [x] Record the OpenAPI GET/PUT/DELETE contract and saved Postman requests. Write failing Activity integration tests and observe RED for the missing routes.
2. [x] Implement V12 table, Identity ownership lock and deletion event, Catalog batch summary facade, Activity store/controller. Verify CRUD, ownership, CSRF, cursor/publication boundaries, deletion rollback/concurrency. Expected: Activity and module tests pass.
3. [x] Add failing frontend tests; implement My List page, per-profile selection, movie-detail save/remove actions and client methods. Expected: frontend suite/lint/build pass.
4. [x] Run saved Postman collection against disposable real HTTP infrastructure; contract/collection lint; full backend verification. Fresh branch review, resolve important findings, record evidence/roadmap and commit.

## Review focus

Deleted-profile saves must never recreate activity; event cleanup must rollback with deletion; hidden movies must not leak metadata; equal saved timestamps and deleted cursor anchors must paginate; late responses on profile change must not modify the new profile's UI.
