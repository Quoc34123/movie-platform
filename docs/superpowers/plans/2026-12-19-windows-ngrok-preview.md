# Windows ngrok Preview Implementation Plan

> **For agentic workers:** Implement this plan task by task in the current workspace; preserve the existing development stack and unrelated changes.

**Goal:** Prepare an isolated HTTPS public preview on the existing Windows host without router access.

**Architecture:** The ngrok agent terminates public TLS and forwards to an Nginx web container bound to Windows loopback. A separate Compose project runs its own API, worker, PostgreSQL, Redis and MinIO with external SMTP; no production service binds publicly. The existing production overlay remains the direct-origin path for a future host.

**Tech Stack:** Docker Compose, Nginx, Spring Boot, Python, ngrok.

**Spec:** User chose an alternative to router configuration after DuckDNS access failed; existing [production handover](../../production/handover.md) supplies the security and readiness gates.

## Constraints

- Keep auth, CSRF, secure cookies and module boundaries intact.
- Do not publish the development stack or its example secrets.
- Do not expose PostgreSQL, Redis or monitoring endpoints.
- Preserve the current Docker containers and volumes.
- Do not claim production readiness under ngrok's free preview limits or with API 503s.

## Tasks

- [x] Add an isolated Compose overlay for MinIO, SMTP and a loopback-only web port; remove conflicting local service port bindings.
- [x] Add Nginx proxy configuration for HTTPS terminated at ngrok, signed upload PUTs to MinIO, existing protected routes and a local health check.
- [x] Extend preflight with a tunnel mode that validates secrets and MinIO/SMTP endpoints but requires no local certificate or R2 account.
- [x] Create an ignored tunnel environment file with the assigned HTTPS URL and fresh internal secrets.
- [x] Validate rendered Compose, Nginx syntax, preflight failure on missing provider values, and the current development stack status.
- [ ] Run the tunnel stack and public route checks only after real SMTP credentials and API readiness pass.
