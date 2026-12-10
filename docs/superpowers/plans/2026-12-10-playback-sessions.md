# Authorized Premium Playback Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans task by task.

**Goal:** Verified Premium viewers play published ready full films using revocable two-minute sessions.

**Architecture:** Playback owns sessions and live access policy; Identity/Billing/Catalog/Media root contracts supply gates. Existing Media gateway verifies viewer capabilities before cache delivery. PostgreSQL serializes the initial two-device cap.

**Spec:** `docs/superpowers/specs/2026-12-10-playback-sessions-design.md`.
**Base:** `14e4508`; branch `feature/playback-authorized-sessions`, existing isolated worktree.

## Global constraints

No cross-module SQL/FKs; bearer plus CSRF for playback mutations; no-store; verified Premium, owned profile, published ready movie; two Identity-session devices/account; 120-second expiry with wall-clock validation; separate viewer/Admin capabilities; no progress/trailer claims.

## Tasks

1. [x] Write OpenAPI/session contract and integration tests; observe missing-route RED.
2. [x] Add V13, Identity live-session facade, latest-ready Media lookup and public grant/policy seam; implement Playback sessions/controllers, viewer capability validation and live gateway rechecks. Verify gates, concurrency, revocation and existing Admin behavior.
3. [x] Write failing frontend tests, share HLS lifecycle while preserving Admin previews, add watch page/session client/renewal and movie navigation. Verify renewal preserves player and stale creation gets closed.
4. [x] Save/lint/run Postman requests against real packaged fixture, full backend/frontend verification, fresh whole-branch review and one tested fix pass. Record evidence and remaining acceptance, update roadmap and commit locally.

Results: [verification record](../../architecture/playback-sessions-verification.md). Backend 197 tests (10 gated skips), frontend 62 tests plus lint/build, 17 saved HTTP assertions and the separately enabled two-API gateway acceptance passed. Review fixes serialize late create/renew/close, including cookie completion, across navigation. Production/browser decoding and trailers/progress/resume remain open.

## Review focus

Concurrent devices across two APIs, expiry during lock waits, live logout/entitlement/profile/publication revocation, cookie scope/domain separation, late create/renew after navigation, renewal without resetting playback. Production/load and actual browser decoding remain unverified until exercised.
