# Local viewer journey acceptance

User explicitly defers Catalog performance and prioritizes completing the product.
Execute inline in the existing isolated worktree; do not tune Catalog scheduling.

Scope: repeatable browser registration, actual queued email to Mailpit, verification,
login, Free denial, simulated Stripe checkout/signed webhook/worker projection,
real HLS decoding, saved progress, Stop/navigation, Continue Watching and resume.
Use public disposable credentials and owned PostgreSQL/Redis/MinIO/Mailpit fixtures.
Reuse the existing Postman Stripe simulation; no real provider calls or charges.
Generate legal synthetic HLS and seed ready Media metadata explicitly: this tests
viewer delivery/decoding, not the Admin upload or FFmpeg job lifecycle.

Ruling: a loopback fixture web server serves the built frontend and forwards API
and authorized private Media requests to the packaged local API. Existing Nginx
private-edge acceptance is separate evidence; this adapter is not production hosting.
The real packaged worker delivers email and projects Billing jobs. Keep credentials
and browser traces in ignored artifacts; browser dependencies are pinned.

- [x] Add browser journey assertions and owned fixture harness; establish the first
  failing run before fixing product behavior.
- [x] Run local journey, diagnose/fix actual failures with regression coverage.
- [x] Run relevant frontend/backend checks, review independently and preserve
  screenshots, summary, provider mode and fixture cleanup evidence.
- [x] Update roadmap/verification with exact local acceptance and remaining real
  Stripe, Admin upload, deployed delivery and concurrency boundaries; commit locally.
