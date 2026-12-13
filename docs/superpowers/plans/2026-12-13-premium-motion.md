# Premium Motion Implementation Plan

**Goal:** Refine motion across existing platform surfaces without new dependencies or delayed interaction handlers.

**Architecture:** Central duration/easing tokens, shared CSS primitives, progressive native-dialog discrete transitions, existing movie artwork loading state and carousel scrolling. Route content animates on mount without remounting authenticated state or video. Scroll reveal progressively enhances home sections using view timelines; content stays visible in unsupported browsers. Reduced motion disables transforms, shimmer and smooth scrolling.

- [x] Audit existing animation and keyboard/focus behavior.
- [x] Add tokens and shared page, button, dropdown, modal/drawer, toast and skeleton motion.
- [x] Refine hero, poster information reveal and scroll reveal; keep carousel native scrolling.
- [x] Verify CSS motion in browser, reduced-motion preferences, existing overlay/home tests, type checking, lint and build; deploy web.

Validation: 9 tests passed across shared UI, HomeHero and Layout; TypeScript build, full frontend ESLint (zero warnings), production Vite build passed. Existing bundle-size advisory remains. Independent review approved; reduced-motion resume icon transform was corrected. `frontend/tests/motion.mjs` passed against the deployed production build using intercepted fixture APIs: durations, native search dialog autofocus/Escape/focus restoration, shared skeleton shimmer and reduced-motion removal. Web container healthy. Browser evidence: `.artifacts/motion-browser.log`. No backend changes or animation dependencies added.

Native-dialog exit is progressive enhancement for browsers supporting discrete display/overlay transitions. Unsupported browsers close immediately; focus restoration and dismissal never wait for animation. Sidebar width/margin transition remains a deliberate small layout transition because actual content reflow is required; no new per-frame JavaScript or persistent will-change layers.
