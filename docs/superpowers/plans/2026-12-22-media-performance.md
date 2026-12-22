# Video performance implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Improve video transfer reliability and processing throughput without weakening publication or upload validation.

**Architecture:** Preserve direct uploads and durable database claims. Add resumable multipart browser uploads, bounded HLS writes, configurable encoder threads and stage measurements.

**Tech Stack:** Java 21, Spring Boot, PostgreSQL, AWS SDK S3, FFmpeg, React, TypeScript, Vitest, Postman.

**Spec:** `docs/superpowers/specs/2026-12-22-media-performance-design.md`

## Global Constraints
- Preserve unrelated dirty working changes; do not commit or stage them.
- MP4 only; maximum source 1 GiB; private original keys and fenced ready publication.
- Multipart parts 16 MiB, browser concurrency three, threshold 64 MiB, session two hours, signed URLs thirty minutes.
- HLS upload concurrency default four (1..8); encoder threads default two (1..8).
- Output 4096 files / 10 GiB; workspace 4100 files / 11 GiB; deadlines remain enforced.
- Keep single PUT compatible; small-file grant and asset expiry sixty minutes.
- No production scaling, GPU provisioning, deployment, cloud publication or unrelated edits.

## Review Focus
- Ambiguous storage writes must not overwrite or accept different output.
- Parallel tasks must finish before workspace removal.
- Multipart completion and deletion must not race publication or resurrect deleted assets.
- Resuming must reject a different selected source and refresh missing grants.
- Longer outputs must remain removable within bounded cleanup pagination.

### Task 1: Worker performance
**Files:** FfmpegTranscoder.java, MediaProcessRunner.java, MediaProcessingWorker.java, focused new HLS uploader/configuration classes and corresponding tests. Do not edit MediaS3ObjectStore.java (Task 2 owns it).
**Interfaces:** Worker consumes existing MediaProcessingStorage; uploader accepts claim prefix, output path and deadline; storage upload remains synchronous. Preserve convenience constructors used by existing tests or update all call sites.
- [x] Add failing tests for bounded concurrency, segment/playlist/master barriers, failure drain, resource bounds and configured encoder threads.
- [x] Run targeted Maven tests to prove failures, implement bounded uploader and resource changes, rerun.
- [x] Add stage timings with fixed labels / safe logs and native FFmpeg coverage; report actual commands and results.

### Task 2: Multipart backend and transfer recovery
**Files:** MediaObjectStore.java, MediaS3ObjectStore.java, MediaUploads.java, MediaUploadCleanup.java, new multipart service/controller/models if needed, V24 migration, API OpenAPI source, tests.
**Interfaces:** Expose the exact three endpoints and MultipartGrant in the spec. Keep all original endpoint shapes unchanged. Extend provider boundary for begin/list/sign-part/complete/abort using stored upload IDs. Coordinate transfer timeout/retry changes here.
- [x] Update OpenAPI contract first; add failing server/provider tests for multipart length checks, missing/duplicate parts, expiry, success/resume, auth/CSRF, completion recovery and cleanup.
- [x] Run red tests, implement durable sessions and provider operations plus sixty-minute single PUT expiry migration, then run green tests.
- [x] Add and execute MinIO multipart integration tests; maintain safe conditional HLS write recovery and pagination covering new bounds.

### Task 3: Browser multipart uploads
**Files:** frontend/src/services/media.ts (or focused multipart module), identity.ts, MediaUploader.tsx, MediaDetailsDrawer.tsx as needed and tests.
**Interfaces:** Consume MultipartGrant and endpoints from Task 2. Reuse small-file uploadSource. Pass AbortSignal and acknowledged-byte callback through multipart transfer, with three workers and bounded transient retry.
- [x] Add failing tests for part slicing/concurrency/retry/cancel/resume and UI progress/reselection.
- [x] Run Vitest red, implement using current UI components, run focused tests green.
- [x] Run complete frontend tests, lint and production build.

### Task 4: Integration, measurement and review
**Files:** application configuration, .env.example, Compose environment forwarding, Postman collection, docs/architecture/media-performance-verification.md, repeatable benchmark harness.
- [x] Add a saved Postman collection for multipart auth/validation lifecycle and lint it against the updated contract.
- [x] Verify backend full suite and native FFmpeg/container tests; compare sequential and parallel HLS upload with a controlled delay fixture and report its limits.
- [x] Record actual evidence, configuration knobs, CORS/IAM/lifecycle requirements and remaining live-R2 verification limits.
- [x] Obtain fresh spec/quality review; address material findings and rerun affected checks.
