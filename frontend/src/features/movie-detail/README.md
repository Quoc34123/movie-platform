# Movie detail

`MovieDetailPage` handles `/movies/:id`, replacing the old catalog detail. The catalog fetch is abortable; errors distinguish 404 and retry. The page's secondary account, progress, membership and similar-film reads fail independently.

`MovieDetails` extends the existing movie presentation with optional original title, storyline, country/language, credits, production, gallery and reviews. Absent data is labelled as absent; catalog order does not become a popularity/recommendation score. Similar movies use the first supplied genre and exclude the current movie. Real recommendations/reviews require backend data. No endpoints were invented.

Full playback uses the existing `/watch/:id?profile=...` route. Actions check account, verified email, an owned profile and the billing API's confirmed `premium` flag. Unknown or failed billing checks never grant access. The playback server remains authoritative. Unfinished saved progress changes Watch Now into Resume Watching; the existing player owns actual seek restoration.

Membership reads every My List cursor page until the film is found or the list ends. Failed reads remain unknown and disable writes. Save/remove updates wait for the server and re-read membership; failed writes retain prior state. Profile changes remount account actions, and window focus refreshes subscription, progress and membership so changes made elsewhere are reflected. Transport cancellation is used for catalog; identity reads use abort/stale-response suppression without changing IdentityClient. No account records are cached persistently.

The trailer Dialog reuses exported `Playback` from WatchPage. A verified viewer explicitly starts a TRAILER session; it never reads/writes full-film progress. Closing the Dialog unmounts Playback, preserving its existing serialized session close/renew lifecycle. The gallery uses the same accessible Dialog for image viewing. Sharing uses native share, then clipboard where available, then a selectable public URL without access tokens.

Title, description, Open Graph fields and canonical link are set on mount and restored on unmount. These are client-side metadata; server rendering is needed for crawlers that do not execute JavaScript.

DEV-only preview: `/movies/preview-film-0?preview=cinema`. It imports the original cinematic fixtures lazily, with explicitly fictional credits, production and review. Saves are local state, Watch Now explains the preview, trailer is a still-image demonstration, and related movie links stay in preview mode. No fixture IDs reach account/playback endpoints. Production eliminates this module.

Checks: detail access/resume and account UI tests, catalog regressions, existing playback lifecycle tests, full lint and TypeScript/Vite build. `node frontend/tests/movie-detail.mjs` uses Edge with test API responses to verify responsive widths, preview isolation, synopsis/gallery, membership and profile changes, resume/Premium gates, sharing fallback, actual trailer session creation/cleanup and metadata. Screenshots are written to `.artifacts/movie-detail`.
