# Account management

Routes: `/account/profile`, `/account/security`, `/account/subscription`, `/account/billing`, `/account/preferences`, `/account/notifications`, `/account/privacy`. `/settings` and `/account` remain profile aliases; `/subscription` retains checkout-return query handling. Guest access preserves the intended destination through login.

`AccountLayout` provides responsive navigation, active-route labels and mobile scrolling to the current section. All forms/cards use the shared tokens and UI controls. `AccountProfile` edits the selected owned profile name, with read-only account email and initials avatar. An actual account-level full-name field, avatar uploads and email changes do not exist in the identity contract.

`AccountSecurity` changes credentials through the authenticated current-password endpoint. Successful changes revoke all sessions and clear the frontend identity; the login page displays a success receipt. Ambiguous failures warn that the change may already have succeeded. Session listing and revoking only other devices are unsupported; existing current-session and all-session logout are provided with confirmation.

`AccountSubscription` uses real subscription, checkout and cancellation APIs. Provider-pending and scheduled cancellation remain distinct. Refresh and cancellation are serialized. Billing shows an explicit missing-API state rather than invented transactions or invoice controls. Notification preferences are unavailable; verification/recovery emails remain request-driven.

`playbackPreferences` stores only non-sensitive defaults in localStorage, keyed by account UUID. It validates stored values and handles unavailable storage. Speed, muted start, best-effort autoplay, audio and subtitle language are applied to new real playback sessions. Tracks must actually exist; user overrides remain authoritative. English is the only implemented UI language. Defaults do not synchronize to other devices.

`useUnsavedChanges` guards regular links, profile switching, browser Back/Forward and reload/close. Passwords and drafts are never stored. The module-level `accountHistoryEvents` registry must load before BrowserRouter mounts; App imports AccountPage eagerly to ensure the history guard runs before the router listener. It preserves registration order through Vite HMR. Global search uses `layouts/guardedNavigation.ts` so keyboard submission also honors draft warnings. Other programmatic transitions should use that helper or the hook's `request` method; successful save/logout transitions proceed intentionally.

Privacy links to per-profile history/watchlist management, confirms browser-default deletion and reuses the existing password-confirmed irreversible account deletion flow. Backend data exports and optional notification delivery are not fabricated.

Validation: focused Vitest tests, real PostgreSQL/Redis/Testcontainers password-change API tests, saved Postman contract requests, Edge account-flow checks (`frontend/tests/account.mjs`) with intercepted APIs and the actual HLS player suite (`frontend/tests/player.mjs`). Browser tests do not verify real email delivery or a live Stripe checkout.
