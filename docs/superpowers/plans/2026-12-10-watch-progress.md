# Watch Progress Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline, task by task.

**Goal:** Profile-owned ordered watch progress, resume and Continue Watching after authorized Premium start.
**Architecture:** Activity owns history; Playback supplies transactional start events and live write authorization. PostgreSQL acknowledges durable checkpoints directly; React checkpoints through the existing lifecycle queue.
**Tech stack:** Existing Java 21/Spring/JDBC/PostgreSQL, React/TypeScript/HLS, OpenAPI and Postman v3.
**Spec:** `docs/superpowers/specs/2026-12-10-watch-progress-design.md`.
**Base:** merged PR #19, `92ce465`; isolated branch `feature/activity-watch-progress`.

## Global constraints

No cross-module SQL/FKs or dependency cycle. Writes require JWT sid plus CSRF, live Playback gates and current writer epoch/sequence. All profile responses no-store. Progress is convenience state. Duration <=86400 seconds; completion >=95%; checkpoints nominally ten seconds. Direct PostgreSQL acknowledged RPO 0; unacknowledged browser loss is unbounded during outages/suspension. No Redis buffer/load/browser acceptance claims.

Session instruction takes precedence over the default TDD workflow: do not add/run tests without an explicit request. Compile/lint and independent read-only review are the verification for this turn; saved HTTP requests remain unexecuted.

## Tasks

1. [x] Define OpenAPI and saved request contract, V14, PlaybackStarted event and PlaybackProgressAccess facade. Implement Activity history read/write, transactional event/delete listeners and keyset Continue Watching. Files: `playback/*`, `activity/internal/WatchProgress*`, V14, module metadata, OpenAPI. Compile production backend with `mvnw -B -Dmaven.test.skip=true package`.
2. [x] Add typed client and progress recorder; apply resume once after metadata, keep snapshot every timeupdate, checkpoint every ten seconds/pause/seek/end and before lifecycle close. Add profile-aware Continue Watching route/nav/page with retry and pagination. Files: `services/activity.ts`, `services/identity.ts`, `features/playback/*`, `features/media/MediaPlayer.tsx`, `features/activity/ContinueWatching.tsx`, `App.tsx`. Run frontend lint/build.
3. [x] Save request examples and CI lint integration without adding test assertions or fixtures and without executing requests locally. Fresh whole-branch reviewer; address important findings in one pass. Write verification limits and roadmap updates, mark implementation scope complete without claiming full acceptance; commit locally, no push/PR.

Results: [implementation and verification scope](../../architecture/watch-progress-verification.md). Compilation, packaging and lint passed. Review fixed exact-start epoch binding and final-save warning ownership. No tests or HTTP/browser scenarios were executed; runtime acceptance remains open.

## Review focus

- Old start/sequence or another device cannot overwrite latest progress; same UUID reused by start still receives a new epoch.
- Delayed writes cannot resurrect a deleted profile or cross source/generation; locks and transaction rollback apply to event initialization.
- Resume does not seek on renewal; old profile completions never update current UI.
- Final snapshot queues before close on Stop, route and profile changes; failures are visible and never called saved.
- Hidden/finished films, empty pages with cursors, bounded input and invalid cursors behave safely.
