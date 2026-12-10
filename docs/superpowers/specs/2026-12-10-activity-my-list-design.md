# Profile My List

Implement the first Phase 06 slice: authenticated viewers save published movies in a list owned by one of their profiles. Continue Watching requires playback progress and remains a following slice. Existing Phase 05 browser and live Stripe acceptance gaps remain open.

## Contract

- `GET /api/v1/profiles/{profileId}/my-list?limit=20&before=...`: bearer required, owned profile required, `no-store`; `{items:[{movieId,title,releaseYear,savedAt}],nextCursor}`. Limit 1..50. Order by savedAt then movieId descending. Cursor encodes timestamp and UUID; malformed or oversized cursors return 400. A removed cursor row does not invalidate subsequent pages.
- `PUT /api/v1/profiles/{profileId}/my-list/{movieId}`: bearer and CSRF, published movie required, idempotent 204 without reordering existing entries. Maximum 500 saved entries/profile (409 for a new entry beyond that limit).
- `DELETE` at the same path: bearer and CSRF; owned profile required; idempotent 204 even if the saved movie was unpublished/deleted.
- Foreign and missing profiles return the same 404. Draft/missing movies cannot be added (404). The account ID always comes from the validated JWT. Saving a movie requires neither Premium nor verified email and grants no playback access.

## Ownership and transactions

Activity owns `activity_my_list`, with UUID references and a profile/movie primary key. No cross-module foreign keys or SQL. Identity exposes an owned-profile lock that participates in the caller's transaction; the account lock already serializing profile deletion is held until Activity commits. Identity publishes a root-package `ProfileDeleted` event synchronously inside its deletion transaction. Activity's synchronous listener removes its profile data in that same transaction, so deletion rollback restores both and late saves fail ownership checks. No dependency from Identity to Activity.

Catalog exposes a bounded batch published-movie summary facade. Activity hydrates one raw keyset page through that facade and hides unpublished/deleted movies. Pagination advances over raw saved rows, so a page can be empty with a next cursor; clients retain Load more in that case. Saving checks current publication; unpublishing after a save is handled by read-time filtering. Stored unpublished rows still count toward the cap and can be removed by movie UUID. No movie-title snapshots that leak drafts.

## Interface

Add authenticated `/my-list` with explicit owned-profile selector, loading/empty/error/retry, incremental pages and removal. Movie detail gets an owned-profile selector and explicit Save to My List / Remove from My List actions, with operation confirmation. Profile selection stays in component state; switching profiles discards prior data and late responses. No browser token/profile persistence or invented playback controls.

## Evidence

Integration tests cover bearer/CSRF, profile isolation, idempotence, keyset deletion/ties, publication filtering, limits, deletion cleanup/rollback and concurrent deletion versus save. Frontend tests cover profile switching, stale responses, removal and failures. Update OpenAPI before implementation, save runnable Postman requests and run collection/contract lint and actual HTTP checks against a disposable local target. Run backend verify, frontend tests/lint/build and fresh branch review. Do not claim Continue Watching or production/load acceptance.
