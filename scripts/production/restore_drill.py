"""Restore a dump into a disposable database in the selected Compose stack."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys

from preflight import ROOT, read_env


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("dump", type=Path)
    parser.add_argument("--env-file", type=Path, default=ROOT / ".env")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--production", action="store_true")
    mode.add_argument("--tunnel", action="store_true")
    args = parser.parse_args()
    if not args.dump.is_file() or args.dump.stat().st_size < 1024:
        raise SystemExit("A nonempty custom-format dump is required")
    values = read_env(args.env_file)
    env = {**os.environ, **values}
    db = "movie_restore_" + secrets.token_hex(6)
    if db == values.get("POSTGRES_DB"):
        raise SystemExit("Refusing to restore into the live database")
    overlay = "compose.tunnel.yml" if args.tunnel else "compose.production.yml" if args.production else None
    files = ["-f", "docker-compose.yml"] + (["-f", overlay] if overlay else [])
    prefix = ["docker", "compose", "--env-file", str(args.env_file), *files, "exec", "-T", "postgres", "sh", "-ec"]

    def command(script: str, input_file=None):
        return subprocess.run([*prefix, script], cwd=ROOT, env=env, stdin=input_file,
                              capture_output=True, text=True, check=True)

    created = False
    try:
        command(f'PGPASSWORD="$POSTGRES_PASSWORD" createdb -U "$POSTGRES_USER" {db}')
        created = True
        with args.dump.open("rb") as source:
            subprocess.run([*prefix, f'PGPASSWORD="$POSTGRES_PASSWORD" pg_restore -U "$POSTGRES_USER" -d {db} --exit-on-error --no-owner --no-privileges'],
                           cwd=ROOT, env=env, stdin=source, capture_output=True, check=True)
        tables = command(f'''PGPASSWORD="$POSTGRES_PASSWORD" psql -U "$POSTGRES_USER" -d {db} -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"''')
        count = int(tables.stdout.strip())
        if count < 1:
            raise RuntimeError("Restored database contains no public tables")
        evidence = {"checkedAt": datetime.now(timezone.utc).isoformat(), "source": str(args.dump.resolve()),
                    "restoredPublicTables": count, "isolatedDatabase": db, "liveDatabaseUntouched": True}
        output = ROOT / ".artifacts" / "production" / "last-restore-drill.json"
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(evidence))
        return 0
    except (subprocess.CalledProcessError, ValueError, RuntimeError) as failure:
        print(f"Restore drill failed ({type(failure).__name__})", file=sys.stderr)
        return 1
    finally:
        if created:
            try:
                command(f'PGPASSWORD="$POSTGRES_PASSWORD" dropdb -U "$POSTGRES_USER" {db}')
            except subprocess.CalledProcessError:
                print(f"Disposable database {db} must be removed manually", file=sys.stderr)


if __name__ == "__main__":
    raise SystemExit(main())
