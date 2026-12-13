# Cinematic HLS player

Keep hls.js/native HLS, short-lived same-origin media grants, serialized playback session lifecycle and existing progress recorder. No backend changes or new playback libraries.

1. Add tested time/range/seek helpers. Replace native controls with an accessible cinematic overlay while preserving native HLS/hls.js setup, validation, renewal and teardown.
2. Implement actual video play/pause, seek/buffered ranges, current/total time, volume/mute, skip, speed, fullscreen and conditional PiP. Settings derive quality/audio/subtitle choices from hls.js or native track lists; unavailable options explain their missing stream/browser capability.
3. Add auto-hide with pointer/focus protection, scoped keyboard shortcuts, double-click fullscreen, loading/buffering and explicit recovery. Never intercept typing or browser shortcuts globally.
4. Restyle WatchPage as a distraction-free screening room with profile selection, real movie title, access-aware startup/error links and unchanged server-authorized playback. Preserve trailer use inside Movie Detail and admin preview. Unsupported episode navigation/countdown is omitted because no episode API exists.
5. Verify native/HLS engine tests, playback/progress lifecycle regressions, control interactions and actual browser media playback using a test-only locally generated HLS fixture if ffmpeg is available. Verify expiry, renewal without seek reset, keyboard/touch, fullscreen, pause/progress and mobile overflow. Lint/build and document limits.

## Verification results

- 23 tests passed across player controls, time/buffer helpers, WebVTT placement, hls.js track selection, existing native/HLS preview and playback lifecycle suites.
- Real Edge playback of ffmpeg-generated HLS passed: resume, play/pause, seeks and saved checkpoints, three-second auto-hide, scoped shortcuts, speed, actual quality variants and WebVTT requests, fullscreen and double-click, native PiP/capability rejection handling, 768/390px controls, 403 access denial and unavailable-media recovery.
- Movie-detail browser regression passed, including trailer session creation and cleanup.
- Desktop/mobile screenshots reviewed under `.artifacts/player`; subtitle legibility and central play icon were corrected after visual review.
- Lint and TypeScript/Vite build passed; the existing hls.js chunk-size advisory remains. No packages or backend changes.
- Native HLS quality remains browser-managed. Missing stream tracks stay disabled. Episode selection, successors and next-episode countdown require episode catalog data and were not simulated.
