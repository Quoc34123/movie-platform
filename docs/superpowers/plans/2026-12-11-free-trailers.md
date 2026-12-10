# Free Trailers Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline, task by task.

**Goal:** Verified Free viewers play only explicitly classified trailer clips; Premium full-film gates remain in force.
**Architecture:** Media owns immutable-through-API source kind and latest-ready lookup; Playback binds mode to kind and rechecks it at every object. Reuse existing lease, cookies, device cap and player; trailer mode never enters Activity progress.
**Tech stack:** Existing Java 21/Spring/JDBC/PostgreSQL, React/TypeScript/HLS, OpenAPI/Postman v3.
**Spec:** `docs/superpowers/specs/2026-12-11-free-trailers-design.md`.
**Base:** `521e21f`, PR #20 still open, stacked branch `feature/playback-free-trailers` in existing isolated worktree.

## Global constraints

No cross-module SQL/FKs/cycles. Missing kind/mode defaults FULL. TRAILER requires live verified login, owned profile, published movie, ready TRAILER source; FULL additionally requires Premium. No anonymous playback. 120-second sessions, sixty-second renewal and two active login slots/account apply to both. Mode switch replaces UUID. No fallback between kinds, no trailer progress event/epoch/write. No tests/fixtures/assertions or HTTP/browser execution without explicit request; compile/lint and read-only review only, runtime acceptance open.

## Tasks

1. [x] Extend OpenAPI first. V15 Media kind and V16 Playback mode, DTO/root metadata compatibility, upload validation/storage and kind-filtered lookups. Bind start/renew/live media policy to mode/kind and deny trailer progress. Files: `media/*`, `playback/internal/*`, migrations and static OpenAPI. Compile production with `mvnw -B -Dmaven.test.skip=true package`.
2. [x] Admin source kind selector and stored type display, typed upload/start mode client. Movie trailer link and profile/mode-aware Watch; reuse player without recorder in trailer mode. Update Pricing copy. Files: `features/media/AdminUploads.tsx`, `features/catalog/CatalogPages.tsx`, `features/playback/WatchPage.tsx`, services, Billing UI. Lint and production build.
3. [x] Save unexecuted request examples, CI collection lint only. Independent branch review and fix important findings once; compile/lint after fixes. Record exact evidence/remaining acceptance and stacked base, update README/roadmap, commit locally. No push/PR/merge in this turn.

Results: [implementation and verification scope](../../architecture/free-trailers-verification.md). Production backend packaging, frontend lint/build, OpenAPI syntax and ten request-example lint passed. Review corrected explicit invalid profile handling. No tests or HTTP/browser execution; runtime acceptance remains open. Rollout must retain kind-aware selection before trailer sources are published.

## Review focus

- Missing/invalid mode/kind and old clients cannot turn a full asset into a trailer; classification never comes from a viewer request.
- Full source is excluded from trailer lookup and vice versa; live kind/movie/generation changes deny old capabilities.
- Renewal and warm-cache authorization keep Premium gates for FULL; trailer cookie cannot authorize full media.
- Trailer starts never rotate full progress epochs or write resume/Continue Watching; changing URL mode tears down old recorder/session before replacement.
- Stack retains V14 then V15/V16; no pretending PR #20 is merged or duplicating its diff when a later PR is opened.
