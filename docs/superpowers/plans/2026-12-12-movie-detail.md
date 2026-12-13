# Immersive movie detail

Preserve React Router, catalog/identity/billing APIs and existing playback lifecycle. No backend or dependencies changes.

1. Define optional rich movie detail types and tested access rules. Live records retain only supplied metadata; development preview uses isolated fictional fixtures.
2. Load the movie with abort/stale protection; add cinematic hero, poster, metadata, expandable synopsis and full storyline. Set and restore title, description, Open Graph metadata and canonical URL.
3. Read subscription, profile progress and watchlist independently. Read paginated watchlist to determine membership; never treat failed reads as unsaved. Mutations are serialized/disabled, synchronized on focus and profile changes, and failures preserve prior state. Gate full playback by sign-in, verified email, profile and provider-confirmed Premium. Keep backend checks authoritative.
4. Reuse existing Playback in a trailer Dialog. Opening the dialog does not automatically start playback; closing unmounts the player and runs its existing session cleanup. Share via native share or clipboard, with a selectable-link fallback.
5. Show storyline, cast/crew carousel, production, media/gallery lightbox, supported reviews, similar genre films and recommendations. Unsupported live data uses compact explanatory copy, not fabricated values. Keep the detail intact when secondary feeds fail.
6. Register the new route implementation and explicit DEV-only preview. Verify model/component regressions, existing playback tests, lint/build, and Edge desktop/mobile, access, synchronization, trailer cleanup, metadata and sharing.

Preview path: `/movies/preview-film-0?preview=cinema`; fictional play actions must never send preview IDs to account/playback APIs. Live similar films are selected by the first supplied genre, not called personalized recommendations.

## Verification results

- Detail model/account UI, catalog regressions and existing playback lifecycle: 21 tests passed.
- Full ESLint and TypeScript/Vite build passed. Existing hls.js size advisory remains.
- Edge movie-detail checks passed for preview write isolation, expandable synopsis, gallery and trailer dialogs, 1024/768/390px layouts, paginated membership, profile-specific resume, confirmed Premium/free gating, share fallback, real trailer session creation and cleanup, metadata and 404.
- Advanced search browser regression also passed after navigating into the replacement detail page.
- Reviewed desktop/mobile screenshots in `.artifacts/movie-detail`. Confirmed production JavaScript excludes detail preview fixtures.
- Backend metadata, gallery/cast/reviews and personalized recommendations remain explicit data dependencies; preview illustrates these with labelled fictional content. Metadata is client-rendered, not SSR.
