# Demo ngrok using the current local database

This mode reuses the `feature-project-setup` Compose project and its existing
PostgreSQL and MinIO volumes. It does not copy or reset data. It differs from
the isolated `movie-platform-tunnel` mode in `windows-ngrok-preview.md`.

The ignored `.env.ngrok.local` contains the current local credentials and SMTP
settings, the ngrok HTTPS origin, and independent random JWT/media signing keys.
Do not commit or share it. Existing login and playback sessions must be renewed.
Use the HTTPS address for the demo, including email links and browser uploads.

From the repository root in PowerShell:

```powershell
docker compose --env-file .env.ngrok.local -p feature-project-setup -f docker-compose.yml -f compose.ngrok-current.yml up -d --no-build --wait
ngrok http http://127.0.0.1:8083 --url=https://disloyal-victory-sphere.ngrok-free.dev
```

Keep ngrok running. The URL is account-specific; another account must use its
assigned hostname and update the public URL and upload endpoint in the env file.
Both `127.0.0.1:8083` and `[::1]:8083` are mapped to the web container, so an
existing agent pointed at `localhost:8083` also works.

The Compose command above uses existing images. After editing source, build the
affected images with the same env file, project name and Compose files before
recreating their containers. Avoid running plain `docker compose up` while using
this mode, because it applies the localhost settings and default Nginx config.

Check local and public service readiness:

```powershell
curl.exe --fail http://127.0.0.1:8083/healthz
curl.exe --fail -H "ngrok-skip-browser-warning: 1" https://disloyal-victory-sphere.ngrok-free.dev/api/v1/health
```

This is a public demo, not a completed production deployment or automatic CD
setup. The full isolated-stack production preflight is not applicable: local
database, MinIO and Grafana credentials are retained, while their management
ports remain bound to loopback. Do not route ngrok directly to these services.
The web proxy blocks internal, actuator and arbitrary object-storage routes.
Application accounts and uploaded media remain the existing data; account
permissions and passwords should be managed accordingly.

Stop public access with Ctrl+C in the ngrok terminal. To return the containers
to their original localhost configuration after stopping ngrok:

```powershell
docker compose -p feature-project-setup -f docker-compose.yml up -d --no-build
```

Docker Desktop, the computer and ngrok must remain running. Free ngrok has
transfer/request quotas and may show a browser warning before the app opens.
No database migration or media re-upload is required to switch modes.
