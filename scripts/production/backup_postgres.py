"""Create a PostgreSQL custom dump, upload it off host, then prune only our old dumps."""
import argparse
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from preflight import ROOT, read_env


def run(command: list[str], env: dict[str, str], **kwargs):
    return subprocess.run(command, cwd=ROOT, env=env, check=True, **kwargs)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env-file", type=Path, default=ROOT / ".env")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--production", action="store_true")
    mode.add_argument("--tunnel", action="store_true")
    parser.add_argument("--skip-metric", action="store_true", help="Only for an isolated local restore drill")
    args = parser.parse_args()
    if (args.production or args.tunnel) and args.skip_metric:
        raise SystemExit("Production or tunnel backup must publish its success metric")
    values = read_env(args.env_file)
    destination = urlparse(values.get("BACKUP_S3_URI", ""))
    endpoint = values.get("BACKUP_S3_ENDPOINT", "")
    if not args.tunnel and (destination.scheme != "s3" or not destination.netloc or not destination.path.strip("/") or not endpoint.startswith("https://")):
        raise SystemExit("BACKUP_S3_URI must be s3://bucket/dedicated-prefix and BACKUP_S3_ENDPOINT must use HTTPS")
    if not args.tunnel and (not values.get("AWS_ACCESS_KEY_ID") or not values.get("AWS_SECRET_ACCESS_KEY")):
        raise SystemExit("Off-host backup credentials are missing")
    if args.tunnel:
        backup_dir = Path(values.get("MOVIE_TUNNEL_BACKUP_DIR", ""))
        if not backup_dir.is_absolute() or backup_dir.resolve().is_relative_to(ROOT):
            raise SystemExit("MOVIE_TUNNEL_BACKUP_DIR must be outside the repository")
        backup_dir.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, **values, "AWS_EC2_METADATA_DISABLED": "true"}
    overlay = "compose.tunnel.yml" if args.tunnel else "compose.production.yml" if args.production else None
    files = ["-f", "docker-compose.yml"] + (["-f", overlay] if overlay else [])
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    name = f"movie-platform-{stamp}.dump"
    local = (backup_dir if args.tunnel else ROOT / ".artifacts" / "production" / "backups") / name
    local.parent.mkdir(parents=True, exist_ok=True)
    local.touch(mode=0o600, exist_ok=False)
    remote_prefix = destination.path.strip("/").rstrip("/") + "/"
    remote_uri = f"s3://{destination.netloc}/{remote_prefix}{name}" if not args.tunnel else None
    dump = ["docker", "compose", "--env-file", str(args.env_file), *files, "exec", "-T", "postgres", "sh", "-ec",
            'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -Z 6']
    try:
        with local.open("wb") as output:
            run(dump, env, stdout=output)
        if local.stat().st_size < 1024:
            raise RuntimeError("Dump is unexpectedly small")
        cutoff = datetime.now(timezone.utc) - timedelta(days=7)
        removed = 0
        if args.tunnel:
            for old in backup_dir.glob("movie-platform-*.dump"):
                if old != local and datetime.fromtimestamp(old.stat().st_mtime, timezone.utc) < cutoff:
                    old.unlink()
                    removed += 1
        else:
            aws = ["aws", "--endpoint-url", endpoint]
            run([*aws, "s3", "cp", str(local), remote_uri, "--only-show-errors"], env)
            listing = run([*aws, "s3api", "list-objects-v2", "--bucket", destination.netloc, "--prefix", remote_prefix,
                           "--output", "json"], env, capture_output=True, text=True)
            objects = json.loads(listing.stdout).get("Contents", [])
            uploaded = [item for item in objects if item.get("Key") == remote_prefix + name and item.get("Size") == local.stat().st_size]
            if not uploaded:
                raise RuntimeError("Uploaded object could not be verified by listing")
            for item in objects:
                key = item.get("Key", "")
                if not key.startswith(remote_prefix + "movie-platform-") or not key.endswith(".dump"):
                    continue
                modified = datetime.fromisoformat(item["LastModified"].replace("Z", "+00:00"))
                if modified < cutoff:
                    run([*aws, "s3api", "delete-object", "--bucket", destination.netloc, "--key", key], env, capture_output=True)
                    removed += 1
        if not args.skip_metric:
            metric_url = values.get("MOVIE_PUSHGATEWAY_URL", "http://127.0.0.1:9092").rstrip("/")
            payload = f"movie_backup_last_success_timestamp_seconds {int(datetime.now(timezone.utc).timestamp())}\n".encode()
            with urlopen(Request(metric_url + "/metrics/job/movie_postgres_backup", data=payload, method="PUT"), timeout=5) as response:
                if response.status // 100 != 2:
                    raise RuntimeError("Backup metric publication failed")
        evidence = {"createdAt": stamp, "localPath": str(local), "remoteUri": remote_uri,
                    "sizeBytes": local.stat().st_size, "remoteVerified": not args.tunnel, "expiredRemoved": removed,
                    "retentionDays": 7}
        evidence_path = ROOT / ".artifacts" / "production" / "last-backup.json"
        evidence_path.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(evidence))
        return 0
    except (subprocess.CalledProcessError, RuntimeError, ValueError, OSError) as failure:
        print(f"Backup failed ({type(failure).__name__}); local dump retained at {local}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
