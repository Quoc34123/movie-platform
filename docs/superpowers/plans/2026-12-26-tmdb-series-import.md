# TMDB series import implementation

Use the existing linked worktree, preserve all pending work, and implement inline. No commit/push is authorized by this request. Follow postman/skills/api-engineer/SKILL.md and serialize heavy checks.

- [x] Record additive OpenAPI contract and provider/simulation findings. Orbit's supplied season endpoint covers one season only; official TMDB TV/search documentation supplies enumeration/search. Signed-out workspace discovery is unavailable; no resources published.
- [x] Write and run failing backend API/HTTP integration tests for TV search/preview, durable enqueue/poll, namespace collision, complete atomic hierarchy, duplicate/retry/stale delivery, publication, and provider failure.
- [x] Add V26 namespace/import-state migration, Jobs status-reader seam, bounded TMDB TV adapter, catalog-owned persistence/controller, worker handler and protected movie sync. Keep provider calls outside catalog transactions.
- [x] Run new backend tests and focused movie adapter/controller/architecture regressions; fix findings. Broader movie import/sync integration runs were attempted but blocked during Testcontainers database startup on this host; see verification record.
- [x] Implement and test dedicated /admin/tv/import UI with URL-backed polling and visible links from series workspaces. Correct TMDB source links for SERIES. Review findings for truncated seasons and unavailable saved jobs were fixed and covered; a status-read race has a confirmed red/green regression.
- [x] Run focused UI tests, TypeScript/build/lint, provider simulation checks and contract lint.
- [x] Package/deploy API, worker and web, migrate without volume resets, and run relevant live HTTP/browser acceptance. Record whether provider checks used authored fixtures or real TMDB, plus remaining device/hardware limits.

Implementation defaults: import all regular seasons as drafts; exclude specials season 0 visibly; vi-VN for TV metadata; existing 50-season/1,000-episode/ordinal limits; no media download; no edits to existing records on duplicate import.

Results and limits: [TMDB series verification](../../architecture/tmdb-series-verification.md).
