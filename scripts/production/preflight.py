"""Fail closed on development values before a production Compose deployment."""
import argparse
import base64
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.error
import urllib.request


ROOT = Path(__file__).resolve().parents[2]
REQUIRED_SECRETS = (
    "POSTGRES_PASSWORD", "MOVIE_JWT_SECRET", "MINIO_ROOT_PASSWORD",
    "MOVIE_EMAIL_TOKEN_KEY", "MOVIE_MEDIA_DELIVERY_SIGNING_KEY",
    "MOVIE_MEDIA_EDGE_SECRET", "MOVIE_MEDIA_SECRET_KEY", "GRAFANA_ADMIN_PASSWORD",
)


def read_env(path: Path) -> dict[str, str]:
    values = dict(os.environ)
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def check(values: dict[str, str], tunnel: bool = False) -> list[str]:
    errors = []
    domain = values.get("MOVIE_DOMAIN", "")
    if not re.fullmatch(r"(?=.{4,253}$)(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}", domain) or domain.endswith((".local", ".example")) or domain == "example.com":
        errors.append("MOVIE_DOMAIN must be a public DNS name")
    if values.get("MOVIE_PUBLIC_URL") != f"https://{domain}":
        errors.append("MOVIE_PUBLIC_URL must equal https://MOVIE_DOMAIN")
    if values.get("MOVIE_AUTH_COOKIE_SECURE", "").lower() != "true":
        errors.append("MOVIE_AUTH_COOKIE_SECURE must be true")
    if tunnel and not domain.endswith((".ngrok-free.dev", ".ngrok-free.app")):
        errors.append("Tunnel mode requires the assigned ngrok HTTPS hostname")
    for name in REQUIRED_SECRETS:
        value = values.get(name, "")
        if len(value) < 32 or any(mark in value.lower() for mark in ("local_", "local-", "fixture", "development", "change-me")):
            errors.append(f"{name} is missing, too short, or a development fixture")
    try:
        if len(base64.b64decode(values.get("MOVIE_EMAIL_TOKEN_KEY", ""), validate=True)) != 32:
            errors.append("MOVIE_EMAIL_TOKEN_KEY must encode exactly 32 bytes")
    except ValueError:
        errors.append("MOVIE_EMAIL_TOKEN_KEY must be valid base64")
    if not tunnel:
        for name in ("MOVIE_TLS_CERT_FILE", "MOVIE_TLS_KEY_FILE"):
            value = values.get(name, "")
            path = Path(value)
            if not value or not (path if path.is_absolute() else ROOT / path).is_file():
                errors.append(f"{name} must name an existing file")
    for name in (("MOVIE_SMTP_HOST",) if tunnel else ("MOVIE_MEDIA_UPLOAD_ENDPOINT", "MOVIE_SMTP_HOST")):
        value = values.get(name, "")
        if not value or "localhost" in value or "127.0.0.1" in value or "mailpit" in value:
            errors.append(f"{name} must point to a production-reachable service")
    if tunnel:
        if values.get("MOVIE_MEDIA_ENDPOINT") != "http://minio:9000":
            errors.append("Tunnel media endpoint must be the private MinIO service")
        if values.get("MOVIE_MEDIA_UPLOAD_ENDPOINT") != values.get("MOVIE_PUBLIC_URL"):
            errors.append("Tunnel upload endpoint must equal the public HTTPS URL")
        if values.get("MOVIE_MEDIA_BUCKET") != "movie-platform-media":
            errors.append("Tunnel media bucket must be movie-platform-media")
        if values.get("MOVIE_MEDIA_ACCESS_KEY") != values.get("MINIO_ROOT_USER") or values.get("MOVIE_MEDIA_SECRET_KEY") != values.get("MINIO_ROOT_PASSWORD"):
            errors.append("Tunnel MinIO credentials must match the media credentials")
        backup_dir = values.get("MOVIE_TUNNEL_BACKUP_DIR", "")
        if not backup_dir or not Path(backup_dir).is_absolute() or Path(backup_dir).resolve().is_relative_to(ROOT):
            errors.append("MOVIE_TUNNEL_BACKUP_DIR must be an absolute directory outside the repository")
    else:
        for name in ("MOVIE_MEDIA_ENDPOINT", "MOVIE_MEDIA_UPLOAD_ENDPOINT"):
            if not values.get(name, "").startswith("https://"):
                errors.append(f"{name} must use HTTPS")
    for name in (("MOVIE_MEDIA_ACCESS_KEY", "MOVIE_SMTP_USERNAME", "MOVIE_SMTP_PASSWORD", "MOVIE_EMAIL_FROM") if tunnel else ("MOVIE_MEDIA_ACCESS_KEY", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "MOVIE_SMTP_USERNAME", "MOVIE_SMTP_PASSWORD", "MOVIE_EMAIL_FROM")):
        if not values.get(name):
            errors.append(f"{name} is required for production")
    if values.get("MOVIE_SMTP_AUTH", "").lower() != "true" or values.get("MOVIE_SMTP_STARTTLS", "").lower() != "true":
        errors.append("SMTP authentication and STARTTLS must be enabled")
    if values.get("MOVIE_STRIPE_SECRET_KEY") and not values["MOVIE_STRIPE_SECRET_KEY"].startswith("sk_test_"):
        errors.append("Only Stripe test-mode keys are supported")
    if not tunnel:
        if not values.get("BACKUP_S3_URI", "").startswith("s3://") or values.get("BACKUP_S3_URI", "").count("/") < 3:
            errors.append("BACKUP_S3_URI must include a dedicated bucket prefix")
        if not values.get("BACKUP_S3_ENDPOINT", "").startswith("https://"):
            errors.append("BACKUP_S3_ENDPOINT must use HTTPS")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env-file", type=Path, default=ROOT / ".env")
    parser.add_argument("--tunnel", action="store_true", help="Validate the loopback-only ngrok HTTPS preview")
    parser.add_argument("--live", action="store_true", help="Check public HTTPS API routes after deployment")
    args = parser.parse_args()
    if not args.env_file.is_file():
        print("Production environment file missing", file=sys.stderr)
        return 1
    values = read_env(args.env_file)
    errors = check(values, tunnel=args.tunnel)
    if not errors:
        overlay = "compose.tunnel.yml" if args.tunnel else "compose.production.yml"
        command = ["docker", "compose", "--env-file", str(args.env_file), "-f", "docker-compose.yml", "-f", overlay, "config", "--quiet"]
        result = subprocess.run(command, cwd=ROOT, env={**os.environ, **values}, capture_output=True, text=True)
        if result.returncode:
            errors.append("Production Compose configuration is invalid")
    if args.live and not errors:
        base = values["MOVIE_PUBLIC_URL"]
        for route in ("/api/v1/health", "/api/v1/auth/csrf", "/api/v1/genres", "/api/v1/movies?limit=20"):
            for attempt in range(10):
                try:
                    with urllib.request.urlopen(base + route, timeout=20) as response:
                        if response.status != 200:
                            errors.append(f"{route} attempt {attempt + 1} returned HTTP {response.status}")
                        elif response.headers.get_content_type() != "application/json":
                            errors.append(f"{route} attempt {attempt + 1} returned non-JSON content")
                        else:
                            json.load(response)
                except urllib.error.HTTPError as failure:
                    errors.append(f"{route} attempt {attempt + 1} returned HTTP {failure.code}")
                except Exception as failure:
                    errors.append(f"{route} attempt {attempt + 1} failed: {type(failure).__name__}")
    for error in errors:
        print("FAIL: " + error, file=sys.stderr)
    if errors:
        return 1
    print("Production preflight passed" + (" including live HTTPS routes" if args.live else " (configuration only)"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
