# Legal Sample Seed Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan inline. Steps use checkboxes for tracking.

**Goal:** Seed a verified, credited, private video/metadata fixture and the existing job through one repeatable local command.

**Architecture:** Keep application modules unchanged. A tools-profile official AWS CLI container accesses local MinIO; PowerShell scripts orchestrate checksum validation and S3 operations. Existing isolated smoke and CI prove the behavior.

**Tech Stack:** PowerShell 5/7, Docker Compose, AWS CLI 2.39.6, existing MinIO/PostgreSQL.

**Spec:** `docs/superpowers/specs/2026-12-04-legal-sample-seed-design.md`.

## Global constraints

- Source bytes: 4,372,373; SHA-256 `b670602fa00934ca27c4351bb0efe7ea7a07fae57284e44226025eeed7c51254`.
- Preserve English output, source/CC BY 3.0/Blender attribution and private storage.
- No binary, secrets or generated reports in Git; no production/provider calls.
- Existing content/policies are never overwritten; tests own isolated projects only.
- Keep API/worker/module boundaries unchanged; record remaining phase gates honestly.

## Review focus

- Credentials or network failure must not be treated as a missing object.
- A corrupted download/cache must fail before storage/job mutations.
- Existing conflicting content or a public policy must fail without changes.
- A second run must retain objects and queue deduplication, without upstream download.
- Native PowerShell argument/output handling must work on Windows and Linux without masking command failures.

### Task 1: Private video and metadata fixture

**Files:** create `infrastructure/docker/sample-seed/sintel-trailer.json`, `infrastructure/docker/sample-seed/aws-config`, `scripts/Seed-LegalSamples.ps1`, `tests/resilience/Test-LegalSampleSeed.ps1`; modify `docker-compose.yml`.

**Interfaces:** `Seed-LegalSamples.ps1 -ComposeArguments <string[]> -CacheDirectory <path> -OutputDirectory <path>` returns a result object with `sampleId`, `bucket`, `created`, `unchanged`, `videoSha256`, `videoLastModified`, `manifestLastModified`, `anonymousReadBlocked`; also saves `seed-result.json`. The manifest owns source/rights/object identifiers. The `seed-media` service runs the official AWS CLI, with read-only cache/manifest/config mounts and local credentials supplied by environment.

- [x] Write an isolated real-MinIO test covering first seed and second run (`created=0`, `unchanged=2`, stable LastModified), JSON attribution, wrong cached bytes, invalid credentials, public policy and conflicting remote bytes; assert anonymous reads fail.
- [x] Run it before implementation; confirm missing seed capability fails.
- [x] Implement the manifest, fixed-endpoint AWS CLI service and core script. Bound downloads, validate bytes first, use conditional/checksummed puts and fail closed for existing content/policies.
- [x] Run the complete isolated seed test; inspect results and cleanup. Commit the tested fixture/seeder.

### Task 2: One-command seed, CI and acceptance evidence

**Files:** create `scripts/Seed-Local.ps1`, `docs/architecture/legal-sample-seed-verification.md`; modify `tests/resilience/Test-FoundationOperations.ps1`, `.github/workflows/ci.yml`, README and roadmap.

**Interfaces:** `Seed-Local.ps1` accepts the same Compose/cache/output arguments, returns the storage result after invoking the existing SQL seed. Smoke consumes these results, invokes the command twice and still checks the existing queue status. CI runs `Test-LegalSampleSeed.ps1` before the full operations smoke.

- [x] Extend operations smoke to assert two runs preserve the sample objects and no-op job deduplication; confirm the orchestration command is missing before implementation.
- [x] Implement the orchestration command and add the focused CI check; update README credits, usage, cache/failure behavior and fixture boundaries.
- [x] Run focused seed checks, complete operations smoke, Compose validation and source scans; configure CI to verify PowerShell 7 and unchanged backend/frontend checks on push.
- [x] Record actual local/remote results and remaining design/domain gates. Commit and push the completed branch; keep this host-owned worktree.

## Execution ledger

Base `b3c9f66`; existing linked worktree reused. The supplied roadmap and repeated request to continue authorize inline execution; no additional approval is needed for routine implementation choices. A fresh builder checks the written design before code, and a fresh reviewer checks the finished branch. Baseline: merged `develop` CI run `47282130147` passed; local Compose config passed.
