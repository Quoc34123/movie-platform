# Phase 08 production handover

Status on 2026-12-19: **deployment package prepared; production acceptance blocked**. No server, DNS name, certificate, R2 bucket, SMTP service or off-host backup bucket has been supplied. The existing [API reliability report](../reports/api-reliability-fix.md) still records intermittent 503s. The Phase 07 load targets are also unmet. Do not direct customers to this stack until the gates below pass on the actual host.

## Topology and limits

Use one 4 CPU / 8 GB host running two Spring Boot APIs, one worker, PostgreSQL, Redis, the private media gateway, Nginx web/TLS, Prometheus, Pushgateway and Grafana. The production overlay disables local MinIO and Mailpit; provide R2 S3 credentials and a real SMTP provider. PostgreSQL, Redis, API management port 9091, Prometheus, Grafana and Pushgateway have no public binding. Only Nginx ports 80 and 443 bind publicly. Loopback-only operational ports still require host firewall rules and private operator access.

This host is one failure domain. Docker health checks and two API processes do not provide host, database or Redis high availability. Media originals/HLS remain private; the edge asks the API for authorization before cache delivery. Keep R2 bucket public access disabled. Configure R2 CORS for browser Admin uploads from the exact HTTPS origin, and verify presigned PUTs before go-live. Cloudflare proxied traffic requires a trusted real-client-IP configuration before rate-limit acceptance; keep the DNS record unproxied until that is tested. Do not trust arbitrary incoming `X-Forwarded-For` or `CF-Connecting-IP` headers.

## Provisioning and deployment

1. Provision a Linux host, firewall ports 22 (restricted), 80 and 443, Docker Compose with `!override` support, Python 3.11+, AWS CLI v2, a DNS A/AAAA record and an HTTPS certificate covering `MOVIE_DOMAIN`. Use a certificate from a publicly trusted CA for direct-origin and Cloudflare-bypass checks. Make the private key readable by the unprivileged Nginx container user/group 101 while keeping it unreadable by other host users; verify the actual UID/GID mapping on the host.
2. Create a private R2 bucket and two least-privilege credential sets: media access for the app and backup access for a **separate off-host bucket**. Configure bucket CORS for browser uploads. Provision production SMTP and optional Stripe **test-mode only** credentials. Set provider budget notifications at 50%, 80% and 100% of the agreed monthly cap; route them to an operator address. The cap and notification recipient are owner decisions, not defaults in source control.
3. Copy [`.env.production.example`](../../.env.production.example) to an untracked `.env` on the host. Fill every required value with unique secrets; set `MOVIE_PUBLIC_URL=https://<domain>`, `MOVIE_AUTH_COOKIE_SECURE=true`, R2 S3 endpoints and HTTPS backup endpoint. `MOVIE_TLS_CERT_FILE` and `MOVIE_TLS_KEY_FILE` must be host paths to the certificate files. Do not reuse the public local fixtures. Keep `.env`, certificates and backup credentials out of Git and CI logs.
4. Run `python scripts/production/preflight.py`. It checks secrets, URLs, certificate files and rendered Compose. Resolve every failure. Then run `docker compose -f docker-compose.yml -f compose.production.yml up -d --build --wait`. Check `docker compose ... ps`, `docker compose ... logs`, and `python scripts/production/preflight.py --live`. The live check requires all four public routes to return 200 over verified HTTPS; intermittent 503 fails acceptance.
5. Configure the GitHub Actions `production` environment with required reviewer approval and secrets `PROD_HOST`, `PROD_USER`, `PROD_SSH_KEY`, `PROD_KNOWN_HOSTS` (the verified SSH host key). The [manual deployment workflow](../../.github/workflows/deploy-production.yml) runs only from `main`, copies source without `.env`/certificates/data, checks preflight on the host, deploys and checks HTTPS routes. CI validates the Compose overlay and alert rules; neither workflow has been run against a production host. Release only a tested commit/image; record the Git SHA and image digests. For rollback, redeploy the previous known-good commit/images. Do not roll back Flyway migrations by replacing a binary against a newer schema; restore an approved database snapshot only through a separate incident decision.

Commands on the host, from the checkout:

```bash
python3 scripts/production/preflight.py
docker compose -f docker-compose.yml -f compose.production.yml up -d --build --wait
python3 scripts/production/preflight.py --live
docker compose -f docker-compose.yml -f compose.production.yml ps
```

## Backup and restore

Schedule `python3 scripts/production/backup_postgres.py --production` nightly. The [systemd service](../../infrastructure/systemd/movie-platform-backup.service) and [timer](../../infrastructure/systemd/movie-platform-backup.timer) use `/opt/movie-platform`; adjust the path, install both under `/etc/systemd/system/`, then run `systemctl daemon-reload && systemctl enable --now movie-platform-backup.timer`. The service needs Docker socket access; treat that as root-equivalent and restrict the operator account. The script creates a PostgreSQL custom-format dump under ignored `.artifacts/production/backups/`, uploads it to `BACKUP_S3_URI`, verifies size from the remote listing, removes only its own `.dump` objects older than seven days in that prefix, and publishes `movie_backup_last_success_timestamp_seconds` to the loopback Pushgateway. An upload/verification/metric failure returns nonzero and retains the local dump. Give the account access only to its backup prefix. Keep bucket-level lifecycle retention as a second control and use provider-side encryption/versioning; deletion rights must stay scoped.

At least once before launch, download the object from the off-host bucket and run `python3 scripts/production/restore_drill.py path/to/downloaded.dump --production`. The drill creates a random temporary database, restores with `pg_restore --exit-on-error`, checks public tables and removes that database. It never targets `POSTGRES_DB`. Keep the generated `.artifacts/production/last-backup.json` and `last-restore-drill.json` with the release evidence. A local dump/MinIO simulation does not count as off-host restore evidence.

Prometheus has six rules for API down, 5xx, p95, heap and missing/stale backup. **Prometheus rules alone do not deliver notifications.** Connect an Alertmanager or Grafana notification contact point to an operator channel and test one firing alert before launch. Add provider budget alerts separately. Review the backup age after every host restart because Pushgateway's in-memory metric is lost on restart and must be republished by the next successful run.

## External load and Cloudflare bypass

Run [the k6 scenario](../../tests/performance/production-smoke.js) from a separate host/network, never from the 4 CPU application host. Record generator specs, target host specs, dataset, Git SHA, timestamp, duration, VUs, statuses, error rate, throughput and p50/p95/p99 in an immutable report. Start with `VUS=1`, then 10 and 50 only after the prior step passes. Example:

```bash
BASE_URL=https://movie.example.com VUS=10 DURATION=5m \
  k6 run --summary-export results-10vu.json tests/performance/production-smoke.js
```

Repeat with Cloudflare proxy enabled and then bypass it by mapping the same domain to the origin IP **on the external generator only**. Keep the HTTPS hostname/SNI unchanged so certificate validation remains active. Compare both runs with an unchanged dataset and workload; never disable TLS verification. Confirm direct-origin access is controlled by firewall/access policy before exposing the origin. The script is a bounded public-route smoke load, not a 50,000-viewer playback simulation.

## Capacity estimate and extraction triggers

The target of 1 million registered users and 50,000 concurrent viewers is **not supported by this single host**. At an assumed 3 Mbit/s average delivered bitrate, 50,000 viewers imply about 150 Gbit/s of media egress (roughly 67.5 TB per hour) before CDN cache efficiency. A CDN/private edge must serve segments, and origin authorization/cache misses must be measured separately. PostgreSQL write volume depends on progress frequency: one write per viewer every ten seconds would be about 5,000 writes/s, far above the current unaccepted Phase 07 target. Keep the monolith until measured API/database/worker saturation; consider extracting the media edge and progress ingest only after sustained load, queue lag, p95 latency and database IOPS identify those bottlenecks. Plan multi-host database, Redis and API availability before marketing-scale traffic.

## Product and credit handover

The UI must keep the Blender attribution for the legal Sintel sample and TMDB attribution/terms wherever TMDB metadata appears. Do not publish media without rights records. Payments are Stripe sandbox only: use `sk_test_`, a test-mode Price and signing secret; use test cards only, never real card data. Verify checkout return, webhook delivery, entitlement projection, playback, cancellation and account deletion on the real host before launch. Outstanding provider scenarios are listed in the [billing verification](../architecture/billing-sandbox-verification.md).

## Acceptance record

Locally validated: Compose production overlay renders with only 80/443 public web ports; Nginx TLS config passes syntax with a temporary certificate; Prometheus accepts six rules; operations scripts compile. Preflight rejects `.env.example` and passes a complete synthetic config (configuration only). A local dump restored into a disposable database with 23 public tables; evidence is `.artifacts/production/last-restore-drill.json`. A fresh local API probe on 2026-12-19 returned 39×200 and 1×503 in 40 mixed requests at concurrency 4 (`.artifacts/production/api-readiness.json`); p95 was 3899 ms. The full backend suite has not been reverified green. No remote deployment, actual off-host backup/restore, Cloudflare bypass, notification delivery, external load run or production cost evidence exists. Leave all four Phase 08 roadmap items open until those checks have artifacts from the real environment.
