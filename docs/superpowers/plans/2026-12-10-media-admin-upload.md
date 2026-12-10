# Admin Media Upload Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task by task.

**Goal:** Complete the Phase 05 Admin Upload interface against existing Media APIs.

**Architecture:** Extend IdentityClient for authenticated Media calls. Keep signed object transfer isolated from application credentials. A focused Admin page owns upload/recovery state; a separate preview component owns HLS lifecycle.

**Tech Stack:** React, TypeScript, CSS Modules, hls.js, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-media-admin-upload-design.md`.

**Base:** `5245bef`; branch `feature/media-admin-upload`, existing linked worktree.

## Global constraints

Existing API contracts and backend authorization; MP4 only, 1..1,073,741,824 bytes; no application credentials on signed PUT; English UI; preview expires after the server grant.

## Task 1: Media client

- [x] Add failing tests in `frontend/src/services/media.test.ts` for signed headers, size/type/expiry validation, failed transfer, authenticated CSRF and 401 refresh.
- [x] Add `media.ts` types and transfer helper; extend `identity.ts` with create/get/complete/preview methods and Admin refresh support.
- [x] Run focused tests; expected: all pass.

## Task 2: Admin page and preview

- [x] Add failing tests in `frontend/src/features/media/AdminUploads.test.tsx` for role denial, successful upload, uncertain completion recovery, expiry/state controls and preview.
- [x] Implement `AdminUploads.tsx`, CSS Module and `MediaPreview.tsx`; add Admin navigation/route and Vite media proxy.
- [x] Verify preview lifecycle, route protection and frontend suite; expected: all pass.

## Task 3: Review and evidence

- [x] Run lint/build and frontend tests; expected: exit 0. Review full diff with a fresh reviewer and resolve important issues.
- [x] Record actual verification and remaining browser/provider gaps, update roadmap/README, commit the completed slice on the new branch.

## Review focus

Expired grants, signed URL credential isolation, upload success followed by lost completion response, unmount during transfer, stale preview or lookup results. Tests should exercise these boundaries rather than just rendering controls.
