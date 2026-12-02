#!/usr/bin/env bash
# One-time setup of a fresh Ubuntu 22.04/24.04 VPS (e.g. Hostinger KVM) for Topsqill.
#
# Run as root on the new server:
#   curl -fsSL https://raw.githubusercontent.com/Stelujin-Datacraft/topsqill-itsm-12/develop/deploy/vps/setup-vps.sh -o setup-vps.sh
#   sudo BRANCH=develop DOMAIN=dev.example.com EMAIL=you@example.com bash setup-vps.sh
#
# Variables (all optional):
#   DEPLOY_USER  Linux user that owns the app and receives GitHub Actions deploys (default: contact)
#   BRANCH       develop for Dev, main for Prod (default: develop)
#   DOMAIN       Hostname to serve over HTTPS via Caddy. Leave empty to serve http://<ip>:8080 only.
#   EMAIL        Contact email for Let's Encrypt certificates (used only with DOMAIN)
#   SWAP_GB      Swap to create when none exists (default: 4)
#
# Safe to run again: every step checks what already exists.
# It does not create .env or build the app; the summary at the end lists those steps.
set -euo pipefail

DEPLOY_USER="${DEPLOY_USER:-contact}"
BRANCH="${BRANCH:-develop}"
DOMAIN="${DOMAIN:-}"
EMAIL="${EMAIL:-}"
SWAP_GB="${SWAP_GB:-4}"
REPO_URL="https://github.com/Stelujin-Datacraft/topsqill-itsm-12.git"
BASE_DIR="/opt/topsqill"
APP_DIR="$BASE_DIR/topsqill-itsm-12"
KEY_NAME="topsqill_actions_deploy"

log() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33mWARN: %s\033[0m\n' "$*"; }

[ "$(id -u)" -eq 0 ] || { echo "Run as root (sudo bash setup-vps.sh)"; exit 1; }
# shellcheck source=/dev/null
. /etc/os-release
[ "${ID:-}" = "ubuntu" ] || warn "Tested on Ubuntu only; detected ${PRETTY_NAME:-unknown}"

log "System packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get upgrade -y -qq
apt-get install -y -qq ca-certificates curl git ufw unattended-upgrades jq
dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null 2>&1 || true
timedatectl set-timezone Asia/Kolkata 2>/dev/null || true

log "Docker"
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
mkdir -p /etc/docker
if [ ! -f /etc/docker/daemon.json ]; then
  cat >/etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "20m", "max-file": "5" }
}
JSON
  systemctl restart docker
fi
systemctl enable --now docker >/dev/null
docker compose version

log "Deploy user: $DEPLOY_USER"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" "$DEPLOY_USER"
fi
usermod -aG docker,sudo "$DEPLOY_USER"
echo "$DEPLOY_USER ALL=(ALL) NOPASSWD:ALL" >"/etc/sudoers.d/90-$DEPLOY_USER"
chmod 440 "/etc/sudoers.d/90-$DEPLOY_USER"
USER_HOME="$(getent passwd "$DEPLOY_USER" | cut -d: -f6)"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$USER_HOME/.ssh"
AUTH_KEYS="$USER_HOME/.ssh/authorized_keys"
touch "$AUTH_KEYS"
# Let the keys that already log in as root (e.g. added in the Hostinger panel) log in as the deploy user too.
if [ -f /root/.ssh/authorized_keys ]; then
  while IFS= read -r line; do
    if [ -n "$line" ] && ! grep -qxF "$line" "$AUTH_KEYS"; then
      echo "$line" >>"$AUTH_KEYS"
    fi
  done </root/.ssh/authorized_keys
fi

log "GitHub Actions deploy key"
DEPLOY_KEY="$USER_HOME/.ssh/$KEY_NAME"
if [ ! -f "$DEPLOY_KEY" ]; then
  ssh-keygen -t ed25519 -N "" -C "github-actions-deploy@$(hostname)" -f "$DEPLOY_KEY" >/dev/null
fi
grep -qxF "$(cat "$DEPLOY_KEY.pub")" "$AUTH_KEYS" || cat "$DEPLOY_KEY.pub" >>"$AUTH_KEYS"
chown -R "$DEPLOY_USER:$DEPLOY_USER" "$USER_HOME/.ssh"
chmod 600 "$AUTH_KEYS" "$DEPLOY_KEY"

log "Swap"
if [ "$(swapon --noheadings | wc -l)" -eq 0 ]; then
  fallocate -l "${SWAP_GB}G" /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  sysctl -q vm.swappiness=10
  echo 'vm.swappiness=10' >/etc/sysctl.d/99-swappiness.conf
else
  echo "Swap already present"
fi

log "Application checkout ($BRANCH)"
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$BASE_DIR" "$BASE_DIR/keys"
chmod 700 "$BASE_DIR/keys"
if [ ! -d "$APP_DIR/.git" ]; then
  sudo -u "$DEPLOY_USER" git clone "$REPO_URL" "$APP_DIR"
fi
sudo -u "$DEPLOY_USER" git -C "$APP_DIR" fetch origin --prune
sudo -u "$DEPLOY_USER" git -C "$APP_DIR" checkout -B "$BRANCH" "origin/$BRANCH"

log "Firewall"
ufw allow OpenSSH >/dev/null
if [ -n "$DOMAIN" ]; then
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
else
  ufw allow 8080/tcp >/dev/null
fi
ufw --force enable >/dev/null
ufw status | sed 's/^/  /'

if [ -n "$DOMAIN" ]; then
  log "Caddy (HTTPS for $DOMAIN)"
  if ! command -v caddy >/dev/null 2>&1; then
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https gnupg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' >/etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq
    apt-get install -y -qq caddy
  fi
  {
    if [ -n "$EMAIL" ]; then printf '{\n  email %s\n}\n\n' "$EMAIL"; fi
    cat <<CADDY
$DOMAIN {
  encode zstd gzip
  reverse_proxy 127.0.0.1:8080
}
CADDY
  } >/etc/caddy/Caddyfile
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null
  systemctl enable --now caddy >/dev/null
  systemctl reload caddy
fi

PUBLIC_IP="$(curl -fsS -4 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')"

log "Done. Next steps"
cat <<EOF

1. Copy the old server's .env and signing keys to this server, then:
     sudo chown $DEPLOY_USER:$DEPLOY_USER $APP_DIR/.env && chmod 600 $APP_DIR/.env
     sudo chown -R $DEPLOY_USER:$DEPLOY_USER $BASE_DIR/keys && chmod 600 $BASE_DIR/keys/*.pem
EOF
if [ -n "$DOMAIN" ]; then
  cat <<EOF
   In .env set (or update):
     CORS_ORIGIN=https://$DOMAIN
     FRONTEND_BIND=127.0.0.1
     BACKEND_BIND=127.0.0.1
EOF
fi
cat <<EOF

2. Build and start (as $DEPLOY_USER):
     su - $DEPLOY_USER
     cd $APP_DIR && docker compose build --no-cache frontend backend && docker compose up -d
     curl -s http://127.0.0.1:3001/api/health/crud

3. Point DNS: A record for ${DOMAIN:-your Dev hostname} -> $PUBLIC_IP
   ${DOMAIN:+Caddy gets the HTTPS certificate automatically once DNS points here.}

4. GitHub -> Settings -> Secrets and variables -> Actions, update:
     DEV_VM_HOST = $PUBLIC_IP
     DEV_VM_USER = $DEPLOY_USER
     DEV_VM_SSH_KEY = the private key printed below (whole block, BEGIN to END)
   (use the PROD_VM_* secrets instead when this server is Prod)

----- GitHub Actions private key ($DEPLOY_KEY) -----
EOF
cat "$DEPLOY_KEY"
echo "----- end of key -----"
