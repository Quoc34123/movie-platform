# Series, seasons and episodes

The accepted scope is the preceding user request: manage seasons/episodes, upload each episode independently, show a season/episode picker, previous/next and optional next-episode autoplay, and retain profile-specific episode progress and a series resume action.

Reuse the existing catalog movie ID as the playable unit. Add immutable contentType MOVIE, SERIES or EPISODE (existing rows default MOVIE). A SERIES is metadata, not a full-video target; an EPISODE has its own existing media assets, playback sessions and watch-progress rows. This avoids changing upload/progress identities or reconstructing media. Premium and verification remain account-level gates. Parent series publication gates episode detail, projection and playback, including renewals.

Catalog adds bounded season/episode metadata and public navigation. Maximum 50 seasons per series and 1,000 episodes per series, with positive integer season/episode numbers <=999 and uniqueness within their parent. Creation/renumbering locks the series to serialize uniqueness/count decisions. Parent deletion must refuse nonempty hierarchies; do not orphan playable rows or silently delete sources. Episode metadata can be edited/published independently; ready video is still enforced by existing playback/media gates. Poster is an optional HTTPS or root-relative URL, inherited from series when not supplied. Seasons have no separate publication flag: published episodes of a published series are visible.

## Contract (additive)

- Existing movie input adds optional `contentType: MOVIE|SERIES` on create. Omitted means MOVIE; updates preserve an omitted type and reject changing it. EPISODE is created only through the episode endpoint. Existing CatalogMovie JSON adds contentType. Existing constructor fixtures keep backwards-compatible overloads.
- GET /movies supports optional contentType=MOVIE|SERIES, with matching cursor/cache keys. Top-level public/admin pages and search exclude EPISODE. Public individual EPISODE detail requires published parent and episode. Existing lists must not expose hidden episodes.
- GET /movies/{seriesId}/seasons and GET /admin/movies/{seriesId}/seasons return `{seriesId,seasons:[{id,seriesId,number,title,episodes:[Episode]}]}`; public reads hide unpublished children/parents. Episode is `{id,seriesId,seasonId,seasonNumber,number,title,synopsis,releaseYear,published,poster}`. Its id IS the backing catalog movie/media/progress ID.
- POST /admin/movies/{seriesId}/seasons and PUT /admin/seasons/{id}: `{number,title}`. POST creates; PUT changes order/title. DELETE /admin/seasons/{id} only when empty.
- POST /admin/seasons/{id}/episodes and PUT /admin/episodes/{id}: `{number,title,synopsis,releaseYear,published,poster}`. Creation is a draft unless explicitly published. DELETE /admin/episodes/{id} follows existing catalog deletion restrictions and preserves media cleanup guarantees; a conflict must not detach an episode.
- GET /movies/{episodeId}/episode-context: `{episode:Episode,series:{id,title,poster,backdrop},previous:Episode|null,next:Episode|null}` in season/episode order, spanning seasons. 404 for non-episodes or unpublished parent/child.
- GET /profiles/{profileId}/series/{seriesId}/resume (authenticated owner, no-store): `{seriesId,episodeId:string|null,positionSeconds:number,progress:[{episodeId,positionSeconds,durationSeconds,completed}]}`. Resume most recently updated published episode; when completed choose the next published episode; when no progress choose the first; when last episode completed replay it from zero. Empty published hierarchy has null episodeId. Never share another profile's progress.

## Cross-module interfaces

`PublishedMovie` adds `String contentType`, retaining its three-argument MOVIE constructor. `CatalogMovies` adds default `boolean isSeries(UUID id)` returning false; its real implementation checks type. Playback rejects FULL for SERIES; uploads reject FULL for SERIES. `PublishedMovies.findPublished` filters unpublished parents for episodes and supplies their type.

Catalog supplies `SeriesEpisodes` with `List<PublishedEpisode> episodes(UUID seriesId)`. `PublishedEpisode` fields: UUID id, UUID seriesId, String seriesTitle, int seasonNumber, int number, String title. It is ordered, bounded and rejects missing/unpublished/non-series parents. Activity uses this interface for owned resume/progress reads; no catalog dependency on activity or media is added.

## Frontend

Admin create form chooses Movie/Series; type is immutable thereafter. Series detail includes a season/episode manager, metadata/publish controls and upload links using each episode ID. Viewer detail shows season selector, episode list and private watched indicators; Watch Now/Resume points to the selected profile's episode. TV discovery reads SERIES from the real catalog. Movie and series cards preserve their kind. Episode playback shows series/season/episode labels, previous/next and an optional autoplay toggle. Autoplay advances only on ended, preserves profile, flushes/closes the previous session before starting another, respects browser play restrictions, and is off by default. Full playback of a parent series URL resolves to an episode before session creation. Existing movie/trailer flows remain.

## Verification and operations

Test catalog validation/order/publication/uniqueness/deletion, playback/media series rejection, progress isolation/resume and frontend controls before claiming completion. Run heavyweight suites and builds serially: this 8GB Windows host previously exhausted RAM. No real Stripe/email operations, protected-media fetching, destructive data reset or cloud publication. Preserve all pre-existing uncommitted fixes. Deploy only after checks; migration is additive and existing film data stays MOVIE.
