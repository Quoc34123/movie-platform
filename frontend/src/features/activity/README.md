# Personal library

Routes: `/my-list` (`/watchlist` alias), `/continue-watching`, `/watch-history`.
Each requires an account and supports the account's owned profiles. Profile
selection is carried in navigation, movie detail links and playback links.

`LibraryPage` provides the cinematic shared shell, poster/landscape cards,
search, sorting, progress, date groups, empty/error/loading states and native
confirmation dialogs. It consumes the existing UI primitives and homepage
artwork component. No additional dependencies or private browser storage.

`useLibrary` owns paginated server data and mutations. It ignores stale reads
after unmount/profile changes, deduplicates appended pages, rejects repeated
cursors, preserves loaded items on pagination errors and restores the complete
original order after a failed optimistic removal. It serializes reads/writes
and mutations per mounted profile. Clear-all waits for the server before
discarding data. Refresh reloads the first page. Search/sort/date/status filters
apply to loaded entries; the UI discloses this and keeps Load more available
when current filters yield no results.

Watchlist uses the existing My List APIs. Added activity APIs use the same
identity, ownership, same-origin CSRF and no-store rules:

| Operation | Behavior |
| --- | --- |
| GET watch-history | Latest positive checkpoint per published film, including completed/hidden Continue Watching entries; opaque timestamp/movie cursor |
| DELETE continue-watching/:movie | Hide only, preserving history/resume; next authorized checkpoint restores visibility |
| DELETE watch-history/:movie | Delete checkpoint and remove from Continue Watching |
| DELETE watch-history | Clear all checkpoints for the selected profile, including other pages/unpublished entries |

History deletion preserves other profiles, subscriptions and saved movies.
It also removes the writer binding, so an already active old playback session
cannot recreate deleted history; starting playback again creates a fresh binding.
V19 adds the visibility flag and a history index. Existing progress APIs and
completion threshold (95%) remain intact.

The catalog currently contains movies only. All/Movies filters are equivalent;
TV Series is visibly unavailable. No season/episode data, posters or total time
spent watching are invented. Cards use the existing artwork fallback until the
API supplies artwork. History displays actual playback position and duration,
not a separate record for each viewing session. Playback availability and
Premium eligibility are enforced by the existing player/backend.

Verification commands from the repository root:

```powershell
npm --prefix frontend run lint
npm --prefix frontend run build
# Run tests serially on machines with limited RAM.
cd frontend
node node_modules/vitest/vitest.mjs run src/features/activity src/features/movie-detail --maxWorkers=1
cd ..
node frontend/tests/library.mjs
postman collection lint postman/collections/personal-library -f warning
postman collection run postman/collections/personal-library -e postman/environments/local.environment.yaml --no-report-events
```

Backend: `backend/mvnw.cmd -Dtest=LibraryApiTests test` (Java 21, Docker).
LibraryApiTests reuses the existing real login/Testcontainers fixture and
tests owned/foreign access, CSRF, completed/hidden history, pagination,
idempotent deletion and old-writer rejection. Browser tests mock API records
and responses; they are UI evidence, not backend integration evidence.
