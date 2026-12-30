# Automatic home rankings from qualified views

Status: counting rules approved by the user ("ok"). Implementation and verification tracked in the companion plan.

## Request and intended result

The user selected automatic view-based ranking for the existing Trending Now and Popular Movies home rails. These rails currently receive empty arrays from `liveFeeds`; publishing a movie does not populate them. Replace those placeholders with rankings based on actual viewing in this application, rather than TMDB popularity or editorial selections.

## Approved counting rules

- Count authenticated FULL playback only. Exclude trailers, denied starts and merely opening a page or creating a playback session.
- Qualify after 30 seconds of observed forward playback in a writer's lifetime. Position alone must not qualify: opening a resumed film at minute 20 or seeking directly to minute 20 must not immediately create a view. Derive credit only from accepted increasing-sequence checkpoints, bounded by server elapsed time and forward position change. Pauses, rewind, duplicate checkpoints and stale writers add no credit. Reset the observation baseline on playback start so stored resume position adds no credit. This is a pragmatic server observation of the current progress protocol, not proof of attention or protection against a malicious modified player.
- Deduplicate by profile, top-level title and UTC calendar day. Reloading or repeatedly starting the same film during the day cannot inflate counts. Another day's qualifying viewing may count again. This is calendar-day deduplication, not a rolling 24-hour limit.
- Attribute episode views to the parent series. Several episodes of one series watched by the same profile on the same UTC day produce one series view.
- Trending Now: up to 10 published movies or series, descending qualifying views over the current UTC day and previous six UTC days.
- Popular Movies: up to 12 published MOVIE titles, descending total qualifying views. Series remain eligible for Trending and their existing dedicated rail, but not this movie-only rail.
- Use stable title-ID ordering for equal counts. Exclude zero-view titles, episodes as independent cards, drafts and deleted titles.
- Start counting with the deployment. Existing watch-history snapshots cannot reliably establish historical view counts or watched duration, so do not invent or backfill views from them. Empty rails explain that qualifying views have not accumulated yet.
- Deleting a profile/account removes its attributed ranking records together with its personal activity. Clearing watch history or dismissing Continue Watching does not erase view records. Rankings may decrease after profile/account or catalog deletion.

## Implementation boundaries

Keep activity as the owner of view qualification and daily attribution. `catalog` already forbids a dependency on `activity`; do not introduce a catalog/activity dependency cycle or query another module's internal tables from a new module.

Extend the public catalog module contract to resolve a published movie/episode to the published top-level ranking title and to retrieve published card metadata for a bounded list of ranked IDs. Activity's ranking read should filter unpublished/deleted titles before applying the final top-N so invalid titles do not crowd out valid ones. Only published episodes with published parents qualify for series attribution.

Use an additive migration after V26 for checkpoint accounting and daily unique view attribution. Qualifying-view writes run in the existing accepted-progress transaction. A database unique key enforces daily deduplication across both API replicas; stale or failed writes must not affect counts. No new client event endpoint is needed, and playback/progress authorization must remain intact.

Expose one public read endpoint, tentatively `GET /api/v1/rankings`, returning `trending` and `popular` arrays of existing catalog movie DTOs with ranking order preserved. Keep the response free of profile/account IDs. An empty collection returns HTTP 200 with empty arrays. Use a short bounded public cache (at most 60 seconds) or no-store initially; avoid the catalog revision cache because progress changes do not advance catalog revisions. Document the actual contract before implementation and save a repeatable API check.

Load rankings independently from the main catalog in HomePage. Preserve the development demo, navigation, artwork, watchlist actions and ranking badges. Provide loading, empty, error and retry states specific to ranking reads; a ranking failure must not hide the rest of Home. Update stale placeholder assertions and existing fetch fixtures as required by the new public request.

## Verification

Backend database/API tests cover below/at threshold, resumed-position and seek behavior, accepted sequence handling, stale writers, repeated starts, trailer exclusion, same-day deduplication across episodes, UTC boundaries, 7-day vs lifetime ordering, movie-only Popular, published filtering, stable ties and profile/account deletion. Verify module boundaries and existing progress/playback tests.

Frontend tests show actual returned ranked cards in server order, correct movie/series links and artwork, ranking failure/retry isolation, and empty rankings without fabricated cards. Run frontend build/lint and relevant suites, report broader-suite failures honestly, then build/recreate affected Docker services and check health and the new read endpoint. Sending real email is outside this task.

## Approval record

The user approved the 30-second threshold, one view per profile/title/UTC day, seven-calendar-day Trending window, movie-only Popular and start-counting-from-deployment behavior. Builder detail: a checkpoint adds at most 15 seconds; jumps greater than four times server elapsed time plus two seconds add no credit. These conservative bounds prevent idle gaps and ordinary seeking from standing in for watched time. They are not a claim of malicious-client resistance.
