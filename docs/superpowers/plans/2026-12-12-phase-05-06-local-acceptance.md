# Phase 05 and 06 local acceptance implementation plan

> **For agentic workers:** Use superpowers:executing-plans to execute these tasks in this existing linked worktree.

**Goal:** Finish all locally reproducible Media, Billing, Playback, Activity and account-deletion acceptance; retain explicit external Stripe gates.

**Architecture:** Keep the existing modular runtime and PostgreSQL progress commits. Extend real-service tests and the disposable browser journey. Only Stripe is simulated; actual Admin uploads must traverse private object storage and the real FFmpeg worker.

**Tech Stack:** Java 21, Spring Boot, PostgreSQL/Redis/Testcontainers, React, Playwright/Edge, Docker, Postman CLI simulation.

**Spec:** Existing Phase 05/06 requirements in `docs/roadmap.md`, `docs/superpowers/specs/2026-12-11-free-trailers-design.md`, `2026-12-11-account-deletion-design.md`, and `2026-12-10-watch-progress-design.md`.

## Global constraints

- English UI/API errors; sandbox payments only; owned disposable test accounts and storage.
- Authorization before private delivery; verification, ownership, source-kind, entitlement and device gates remain live.
- Keep direct PostgreSQL progress durability (RPO 0 for acknowledged commits); Redis write-behind and throughput are Phase 07.
- User confirmed no Stripe credentials: complete local work first; never label simulation as real Stripe acceptance.
- Existing no-tests notes describe earlier slices; this request authorizes the acceptance tests necessary to finish these phases.

## Review focus

- Trailer capability must never authorize a FULL source or alter FULL progress.
- Concurrent tabs and stale/out-of-order progress must preserve the newest writer and latest sequence.
- Account deletion and profile mutations must serialize without resurrecting data; failures roll back the entire local deletion.
- Lost/abrupt browser departure preserves only acknowledged progress; renewal must not reset position.
- Provider cleanup failure must leave local access revoked and cleanup retryable; late events cannot regrant membership.

### Task 1: Runtime security and transaction acceptance

**Files:** Extend `backend/src/test/java/com/movieplatform/playback/internal/PlaybackApiTests.java`; add Identity deletion and Activity progress tests beside their implementations. Production fixes only for reproduced failures.

**Interfaces:** Consume actual MockMvc bearer/CSRF routes, real PostgreSQL and Redis, module root events. Produce executable source-kind, progress ordering, rollback and deletion-race evidence.

- [x] Run baseline backend/frontend suites and record their results.
- [x] Add contract-derived tests for Free trailer/full denial, renewal/source binding and progress isolation; progress numeric bounds, duplicate ordering, writer replacement, completion and deletion rollback/race; deletion auth/CSRF/password/confirmation, atomic cleanup, rollback, provider failure/retry and late mutation denial.
- [x] Run targeted tests. For any product failure, reproduce first and apply the smallest fix; rerun targeted and full suites.

### Task 2: Actual upload and complete local browser journey

**Files:** `tests/journey/run.py`, `frontend/e2e/viewer-journey.mjs`, `postman/mocks/stripe-sandbox/handler.js`, existing saved collections as needed.

**Interfaces:** Runner provides a generated legal MP4, Admin fixture credentials and real worker FFmpeg binaries; browser uploads FULL/TRAILER through Admin studio. Existing simulator supplies provider HTTP. Produce JSON assertion summary, source hashes and owned-resource teardown evidence.

- [x] Extend journey to upload separate FULL/TRAILER assets, wait for real transcodes, reload inspection and decode Admin preview.
- [x] Exercise Free trailer decoding/full denial, periodic checkpoint, actual sixty-second renewal, resume/navigation, multiple-tab writer replacement, cancel-at-period-end, Privacy and password-confirmed account deletion.
- [x] Add missing documented simulation cleanup operations, preserving provider ownership checks and explicit unsupported-operation failures. Execute actual worker cleanup and signed late webhook replay.
- [x] Run browser journey to exit zero and inspect database, simulation log, screenshots and cleanup evidence. Fix failures only after reproduction.

### Task 3: Evidence and roadmap handoff

**Files:** `docs/architecture/phase-05-06-local-verification.md`, affected verification/runner docs, `docs/roadmap.md`, `README.md`, simulator context.

**Interfaces:** Consume recorded suite/browser artifacts; produce an auditable distinction between complete local acceptance and external Stripe gates.

- [x] Run full backend/frontend suites, frontend lint/build, changed collection/spec lint and diff whitespace check.
- [x] Obtain one fresh review of changes and resolve important findings with regression checks.
- [x] Update only demonstrated roadmap items; real hosted checkout/event delivery remains open without credentials. Document exact reproducible commands, results and remaining Phase 07/08 work.
