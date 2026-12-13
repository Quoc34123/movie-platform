# Admin Settings Implementation Plan

**Goal:** Provide an authorized settings workspace without inventing runtime configuration APIs.

**Architecture:** Existing AdminShell provides role protection. Nine URL-addressable tabs reuse shared UI primitives. Repository capability descriptions are explicitly distinguished from live configuration. Existing plan API supplies billing policy; existing admin user detail supplies the latest retained account/profile events for a validated account UUID. Neither response is a global configuration or system audit API.

**Tech stack:** Existing React, TypeScript, Router, CSS modules and Vitest. No backend changes or dependencies.

- [x] Add regression tests for tabs, unsupported writes, lazy reads, UUID validation and private data cleanup.
- [x] Implement SettingsPage, capability model and responsive token-based styles; replace placeholder route.
- [x] Run relevant tests, TypeScript, ESLint and build. Deploy web and verify navigation.

Verification: three Settings Vitest tests passed; TypeScript build, scoped ESLint with zero warnings and Vite production build passed (existing bundle-size advisory remains). Independent reviewer found no important issues. Web container recreated healthy. Existing admin Playwright regression passed at 1440/1024/390px, extended with nine Settings tabs, audit form validation and screenshots. Browser uses intercepted test fixtures, not production audit data. Log: `.artifacts/settings-admin-browser.log`.

No settings can currently be persisted by an administrator. Save/reset, dirty indicators and sensitive-write confirmations must not imply nonexistent writes. Each section identifies the missing backend contract. Audit access is account-scoped and limited to existing retained events, not a complete immutable system audit log. Never read or display environment variables, secrets, storage configuration or credential placeholders.
