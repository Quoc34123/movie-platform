# Authentication

`AuthPages.tsx` implements login, registration, password recovery, reset and explicit email verification. `AuthPages.module.css` uses the shared cinematic design tokens; AuthLayout supplies branding, original optimized backdrop imagery and support links.

All writes use the existing IdentityClient, including its CSRF headers, refresh cookie and in-memory access token. Credentials, email tokens and session tokens are never written to local/session storage. Recovery and registration acknowledge requests without revealing account existence.

`authModel.ts` validates password length in Unicode characters and UTF-8 bytes, profile name length and internal return destinations. `AuthRedirect.tsx` carries the protected pathname/query into login. Auth routes are excluded from return destinations; hashes are never carried. Login preserves `next` when linking to registration and returning to login.

Email links use `#token=...`. Token capture is StrictMode-safe, the fragment is scrubbed with replaceState, and verification requires an explicit button press. Reset validates confirmation and clears account UI state after the API succeeds.

Full name maps to the backend's existing first viewing-profile name (50 characters). Terms agreement is a client-side requirement; this does not create a server-side legal consent record. There are no implemented social providers or optional remember-me duration, so neither is displayed. The existing backend cookie determines session lifetime.

Checks: focused Vitest suites; `tests/auth.mjs` runs Edge against the Vite development server with intercepted API responses and checks responsive layouts and the intended-login redirect. It does not verify actual email delivery or provider configuration.
