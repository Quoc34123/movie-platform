# Media upload Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline, then one fresh whole-branch review.

**Goal:** Implement the first Phase 05 slice: private admin upload grants, verified input assets and 24-hour abandoned cleanup.
**Architecture:** Media-owned transactional state and SDK-backed S3 capabilities; Catalog root existence facade; worker-only durable cleanup.
**Tech Stack:** Java 21/Spring JDBC, PostgreSQL 17, AWS S3 SDK 2.60.0, MinIO/R2.
**Spec:** `docs/superpowers/specs/2026-12-05-media-upload-design.md`

## Global Constraints

English API errors; admin + CSRF; no-store; UUID cross-module references; private original objects; grant 10 minutes; bytes 1–1,073,741,824; video/mp4 only. Network calls outside database transactions. No FFmpeg, playback or Billing claims.

## Review Focus

- Presigned grant replay cannot overwrite verified content or authorize reads/deletes.
- Expiry/cleanup racing completion cannot create an uploaded abandoned object.
- Crashes and storage failures cannot permanently lose cleanup work.
- Missing storage configuration cannot prevent unrelated modules from starting.
- Admin failures never leak signed URLs or credentials to viewers/logs.

### Task 1: State, contract and bounded upload provider

Files: OpenAPI; AWS SDK dependency; CatalogMovies facade; Media models/store/provider; V9 migration; MediaUploadTests.
Interfaces: `CatalogMovies.exists(UUID):boolean`; `MediaObjectStore.grant(String,long,String,Duration):SignedUpload`; `head(String):StoredObject`; `delete(String):void`; `MediaUploads.create(UUID,UploadInput):UploadGrant`, `asset(UUID):MediaAsset`, `complete(UUID):MediaAsset`.
- [x] Update OpenAPI before implementation.
- [x] Write failing state/service tests for input bounds, missing movie, ten-minute grants, exact metadata, absent objects, expired/idempotent/concurrent completion and provider outage.
- [x] Run targeted tests, observe missing implementation failures.
- [x] Implement state/SDK with signed write-once headers and conditional state update.
- [x] Add real MinIO tests for signed PUT, wrong type/length, replay/unsigned read denial and HEAD/delete behavior; run targeted tests and commit.

### Task 2: Admin HTTP and durable worker cleanup

Files: MediaController/Errors; MediaUploadCleanup; MediaUploadApiTests/CleanupTests.
Interfaces: controller paths from spec; `MediaUploads.claimCleanup():List<CleanupUpload>` and `cleaned(UUID):void`; `MediaUploadCleanup.sweep():void`.
- [x] Write failing HTTP tests for anonymous/viewer/admin/CSRF, no-store, safe missing state and validation.
- [x] Write failing cleanup tests for 24-hour boundary, uploaded retention, abandoned tombstones, provider failure/retry, duplicate cleanup and concurrent claimers.
- [x] Implement controller and a separate worker scheduler; real storage IO stays outside transactions.
- [x] Run Media tests and commit.

### Task 3: Local operations, evidence and delivery

Files: Compose/environment; private bucket initialization/seed workflow; saved Postman requests and CI lint; verification record/roadmap/README.
- [x] Configure SDK endpoints/credentials and private local bucket initialization without changing existing access policies.
- [x] Save admin denial/CSRF/invalid input requests, lint OpenAPI and collection.
- [x] Run full sequential backend clean verify; frontend regression tests/lint/build; real MinIO integration tests. Record executed evidence and R2/FFmpeg limits.
- [x] Request one fresh whole-branch review; reproduce and fix material findings.
- [x] Update roadmap for this slice, commit, push feature branch and create PR into develop using the user's established delivery workflow.
