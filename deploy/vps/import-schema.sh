#!/usr/bin/env bash
# Copy schema (and optionally data) from a hosted Supabase Postgres into the
# self-hosted database on this VPS.
#
# Usage (as root, on the VPS):
#   sudo bash deploy/vps/import-schema.sh 'postgresql://postgres.PROJECT:PASSWORD@aws-0-REGION.pooler.supabase.com:6543/postgres'
#
# Get the URI from Supabase → Project Settings → Database → Connection string
# (URI, session mode / port 5432 if the pooler rejects pg_dump).
set -euo pipefail

SRC_URL="${1:-}"
SB_DIR="${SB_DIR:-/opt/topsqill/supabase-project}"
DUMP_DIR="${DUMP_DIR:-/opt/topsqill/db-import}"
WITH_DATA="${WITH_DATA:-1}"

die() { printf '\033[1;31mERROR: %s\033[0m\n' "$*"; exit 1; }
log() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }

[ "$(id -u)" -eq 0 ] || die "Run as root"
[ -n "$SRC_URL" ] || die "Pass the source Postgres URI"
[ -f "$SB_DIR/.env" ] || die "Self-hosted Supabase is not installed ($SB_DIR)"
docker inspect supabase-db >/dev/null 2>&1 || die "supabase-db container is not running"

if ! command -v pg_dump >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq postgresql-client
fi

mkdir -p "$DUMP_DIR"
chmod 700 "$DUMP_DIR"
schema="$DUMP_DIR/schema.sql"
data="$DUMP_DIR/data.sql"

log "Dump schema from hosted Supabase"
pg_dump "$SRC_URL" --schema-only --no-owner --no-acl --exclude-schema=realtime --exclude-schema=_realtime \
  >"$schema"

if [ "$WITH_DATA" = "1" ]; then
  log "Dump data (auth + public + storage)"
  pg_dump "$SRC_URL" --data-only --no-owner --no-acl --disable-triggers \
    --schema=auth --schema=public --schema=storage \
    >"$data"
fi

log "Apply schema inside supabase-db"
# Ignore already-exists errors from objects the self-hosted image already created.
docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=0 <"$schema" \
  | tee "$DUMP_DIR/schema.apply.log" | tail -20

if [ "$WITH_DATA" = "1" ] && [ -s "$data" ]; then
  log "Apply data"
  docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=0 <"$data" \
    | tee "$DUMP_DIR/data.apply.log" | tail -20
fi

log "Reload PostgREST schema cache"
docker exec supabase-db psql -U postgres -d postgres -c "NOTIFY pgrst, 'reload schema';" || true

log "Import finished. Check $DUMP_DIR/*.apply.log for errors."
