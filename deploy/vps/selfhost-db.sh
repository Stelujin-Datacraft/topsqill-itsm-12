#!/usr/bin/env bash
# Install self-hosted Supabase (Postgres + Auth + REST + Storage + Functions)
# on the Hostinger Dev VPS and point the Topsqill app at it.
#
# The app is not a plain-Postgres app: the frontend and Nest talk to
# Supabase Auth / PostgREST / Storage. A postgres container alone is not enough.
#
# Run as contact (docker group) on the VPS:
#   sudo PUBLIC_URL=http://189.72.189.236 bash deploy/vps/selfhost-db.sh
#
# Safe to re-run: skips clone when /opt/topsqill/supabase-project already exists.
set -euo pipefail

PUBLIC_URL="${PUBLIC_URL:-http://189.72.189.236}"
BASE_DIR="${BASE_DIR:-/opt/topsqill}"
APP_DIR="${APP_DIR:-$BASE_DIR/topsqill-itsm-12}"
SB_DIR="${SB_DIR:-$BASE_DIR/supabase-project}"
SETUP_REF="${SETUP_REF:-self-hosted/v0.8.6}"

log() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33mWARN: %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mERROR: %s\033[0m\n' "$*"; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Run as root: sudo PUBLIC_URL=$PUBLIC_URL bash $0"
command -v docker >/dev/null || die "Docker is not installed"
docker compose version >/dev/null || die "docker compose plugin missing"
[ -d "$APP_DIR" ] || die "App repo missing at $APP_DIR"
id contact >/dev/null 2>&1 || die "deploy user 'contact' missing"

upsert_env() {
  # upsert_env FILE KEY VALUE
  local file="$1" key="$2" value="$3"
  python3 - "$file" "$key" "$value" <<'PY'
import sys
from pathlib import Path
path, key, value = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
text = path.read_text() if path.exists() else ""
lines = text.splitlines(True)
out, found = [], False
for line in lines:
    if line.startswith(f"{key}="):
        out.append(f"{key}={value}\n")
        found = True
    else:
        out.append(line)
if not found:
    if out and not out[-1].endswith("\n"):
        out.append("\n")
    out.append(f"{key}={value}\n")
path.write_text("".join(out))
PY
}

read_env() {
  grep "^$1=" "$2" 2>/dev/null | head -n1 | cut -d= -f2-
}

log "Self-hosted Supabase at $SB_DIR (public URL $PUBLIC_URL)"

if [ ! -f "$SB_DIR/.env" ]; then
  log "Bootstrap official Supabase docker project"
  tmp=$(mktemp)
  curl -fsSL https://supabase.link/setup.sh -o "$tmp"
  chmod +x "$tmp"
  mkdir -p "$BASE_DIR"
  (
    cd "$BASE_DIR"
    sh "$tmp" --skip-deps -y --project-dir "$(basename "$SB_DIR")" --ref "$SETUP_REF"
  )
  rm -f "$tmp"
else
  log "Existing $SB_DIR — skipping clone"
fi

[ -f "$SB_DIR/.env" ] || die "Supabase .env was not created"

log "Configure URLs and Dev-friendly auth"
upsert_env "$SB_DIR/.env" SUPABASE_PUBLIC_URL "$PUBLIC_URL"
upsert_env "$SB_DIR/.env" API_EXTERNAL_URL "$PUBLIC_URL/auth/v1"
upsert_env "$SB_DIR/.env" SITE_URL "$PUBLIC_URL"
upsert_env "$SB_DIR/.env" ADDITIONAL_REDIRECT_URLS "${PUBLIC_URL},${PUBLIC_URL}/**,${PUBLIC_URL}/auth/callback"
upsert_env "$SB_DIR/.env" ENABLE_EMAIL_AUTOCONFIRM true
upsert_env "$SB_DIR/.env" ENABLE_ANONYMOUS_USERS true
upsert_env "$SB_DIR/.env" FUNCTIONS_VERIFY_JWT false
upsert_env "$SB_DIR/.env" FUNCTIONS_MEMORY_LIMIT 768m

log "Bind API + Postgres to loopback only (Docker publish bypasses ufw)"
python3 - "$SB_DIR/docker-compose.yml" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1])
t = p.read_text()
repls = [
    ("- ${API_GW_HTTP_PORT:-${KONG_HTTP_PORT:-8000}}:8000/tcp",
     "- 127.0.0.1:${API_GW_HTTP_PORT:-${KONG_HTTP_PORT:-8000}}:8000/tcp"),
    ("- ${POSTGRES_PORT}:5432",
     "- 127.0.0.1:${POSTGRES_PORT}:5432"),
    ("- ${POOLER_PROXY_PORT_TRANSACTION}:6543",
     "- 127.0.0.1:${POOLER_PROXY_PORT_TRANSACTION}:6543"),
]
for old, new in repls:
    if new in t:
        continue
    if old not in t:
        raise SystemExit(f"port pattern not found in compose: {old}")
    t = t.replace(old, new, 1)
p.write_text(t)
print("loopback ports patched")
PY
install -m 644 "$APP_DIR/deploy/vps/supabase-compose.override.yml" \
  "$SB_DIR/docker-compose.override.yml"

log "Install Caddy routes for /auth /rest /storage /functions"
install -m 644 "$APP_DIR/deploy/vps/Caddyfile.dev" /etc/caddy/Caddyfile
systemctl reload caddy

log "Copy edge functions from the app repo (keep self-hosted main/ worker)"
mkdir -p "$SB_DIR/volumes/functions"
if [ -d "$APP_DIR/supabase/functions" ]; then
  cp -a "$APP_DIR/supabase/functions/." "$SB_DIR/volumes/functions/"
fi

log "Start Supabase stack (first pull is several minutes)"
cd "$SB_DIR"
docker compose pull
sh run.sh start

log "Wait for Auth via the local gateway"
anon=$(read_env ANON_KEY "$SB_DIR/.env")
ok=0
for i in $(seq 1 40); do
  code=$(curl -s -o /tmp/sb-auth.txt -w "%{http_code}" -m 5 \
    -H "apikey: $anon" \
    http://127.0.0.1:8000/auth/v1/health || true)
  if [ "$code" = "200" ]; then ok=1; break; fi
  sleep 3
done
[ "$ok" = 1 ] || warn "Auth health is not 200 yet (last HTTP ${code:-none}). Check: cd $SB_DIR && docker compose ps"

log "Point the Topsqill app at local Supabase"
app_env="$APP_DIR/.env"
[ -f "$app_env" ] || die "$app_env missing"
if [ ! -f "$APP_DIR/.env.cloud-supabase.bak" ]; then
  cp -a "$app_env" "$APP_DIR/.env.cloud-supabase.bak"
  chmod 600 "$APP_DIR/.env.cloud-supabase.bak"
fi
anon=$(read_env ANON_KEY "$SB_DIR/.env")
service=$(read_env SERVICE_ROLE_KEY "$SB_DIR/.env")
pgpass=$(read_env POSTGRES_PASSWORD "$SB_DIR/.env")
[ -n "$anon" ] && [ -n "$service" ] && [ -n "$pgpass" ] || die "Supabase keys missing from $SB_DIR/.env"

upsert_env "$app_env" SUPABASE_URL "$PUBLIC_URL"
upsert_env "$app_env" BACKEND_SUPABASE_URL "http://host.docker.internal"
upsert_env "$app_env" SUPABASE_PUBLISHABLE_KEY "$anon"
upsert_env "$app_env" SUPABASE_ANON_KEY "$anon"
upsert_env "$app_env" SUPABASE_SERVICE_ROLE_KEY "$service"
upsert_env "$app_env" VITE_SUPABASE_URL "$PUBLIC_URL"
upsert_env "$app_env" VITE_SUPABASE_PUBLISHABLE_KEY "$anon"
upsert_env "$app_env" VITE_SUPABASE_ANON_KEY "$anon"
upsert_env "$app_env" CORS_ORIGIN "$PUBLIC_URL"
# Leave ITAM_DISCOVERY_DATABASE_URL unset until the discovery schema is imported.
# Pointing it at an empty self-hosted DB hangs Nest boot.

chown contact:contact "$app_env" "$APP_DIR/.env.cloud-supabase.bak"
chmod 600 "$app_env"
# Do not chown volumes/db/data — Postgres inside the image runs as uid 100.
chown contact:contact "$SB_DIR" "$SB_DIR/.env"
if [ -d "$SB_DIR/volumes/db/data" ]; then
  chown -R 100:101 "$SB_DIR/volumes/db/data"
fi

cat <<EOF

Self-hosted Supabase is up.

  Studio (on the VPS only):  http://127.0.0.1:8000
  API (via Caddy):           $PUBLIC_URL/rest/v1/
  Postgres (loopback):       postgresql://postgres:***@127.0.0.1:5432/postgres

Next: import the existing Dev schema. Git migrations are incremental and do
NOT contain the full baseline (user_profiles, organizations, …). Dump from
the current Dev project, then:

  sudo bash $APP_DIR/deploy/vps/import-schema.sh \\
    'postgresql://postgres.uflwuiniccqvevcafhad:PASSWORD@aws-0-REGION.pooler.supabase.com:6543/postgres'

Then rebuild the frontend so the new URL/key are baked in:

  su - contact -c 'cd $APP_DIR && docker compose build --no-cache frontend && docker compose up -d'

EOF
