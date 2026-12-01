#!/usr/bin/env bash
# One-time install of the China purchase tracker on an Ubuntu/Debian VPS (e.g. Hostinger).
# Run as root from the app folder:  sudo bash deploy/install.sh app.example.com
# The domain must already point (A record) to this server's IP.
set -euo pipefail

DOMAIN="${1:?usage: install.sh <domain>}"
APP_DIR=/opt/china-tracker
DATA_DIR=/var/lib/china-tracker
SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)"

# If another web server (nginx/apache/an existing site) already uses port 80/443, do NOT install Caddy.
USE_CADDY=1
if ss -ltnp 2>/dev/null | grep -E ':(80|443)\s' | grep -vq caddy; then
  USE_CADDY=0
  echo "!! Port 80/443 is already used by another web server. Caddy will NOT be installed."
  echo "!! The app will run on 127.0.0.1:8080; add the reverse-proxy snippet from DEPLOY.md to your existing server."
fi
echo "==> Installing Node.js 22"
apt-get update -y
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
if [ "$USE_CADDY" = 1 ] && ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

echo "==> Copying app to $APP_DIR"
id -u tracker >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin tracker
mkdir -p "$APP_DIR" "$DATA_DIR"
cp -r "$SRC_DIR/server.js" "$SRC_DIR/ai.js" "$SRC_DIR/package.json" "$SRC_DIR/package-lock.json" "$SRC_DIR/public" "$APP_DIR/"
(cd "$APP_DIR" && npm ci --omit=dev --no-audit --no-fund)
chown -R tracker:tracker "$DATA_DIR"

ENV_FILE=/etc/china-tracker.env
if [ ! -f "$ENV_FILE" ]; then
  read -rsp "Choose a PIN for Dr. Mahmoud: " OWNER_PIN; echo
  read -rsp "Choose a PIN for the agent: " AGENT_PIN; echo
  read -rsp "Anthropic API key for the AI assistant (leave empty to turn the assistant off): " ANTHROPIC_API_KEY; echo
  cat > "$ENV_FILE" <<EOF
OWNER_PIN=$OWNER_PIN
AGENT_PIN=$AGENT_PIN
PORT=8080
DATA_DIR=$DATA_DIR
APP_TZ=Africa/Cairo
REMINDER_HOUR=9
ANTHROPIC_API_KEY=$ANTHROPIC_API_KEY
EOF
  chmod 600 "$ENV_FILE"
fi

echo "==> Creating service"
cat > /etc/systemd/system/china-tracker.service <<EOF
[Unit]
Description=China purchase tracker
After=network.target

[Service]
EnvironmentFile=$ENV_FILE
WorkingDirectory=$APP_DIR
ExecStart=/usr/bin/node --no-warnings $APP_DIR/server.js
User=tracker
Restart=always

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now china-tracker
systemctl restart china-tracker

if [ "$USE_CADDY" = 1 ]; then
echo "==> HTTPS with Caddy for $DOMAIN"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
  encode gzip
  request_body { max_size 30MB }
  reverse_proxy 127.0.0.1:8080
}
EOF
systemctl reload caddy || systemctl restart caddy
fi

echo "==> Daily backup of the data folder (kept 14 days)"
cat > /etc/cron.daily/china-tracker-backup <<EOF
#!/bin/sh
mkdir -p /var/backups/china-tracker
tar -czf /var/backups/china-tracker/data-\$(date +%F).tgz -C $DATA_DIR .
find /var/backups/china-tracker -name 'data-*.tgz' -mtime +14 -delete
EOF
chmod +x /etc/cron.daily/china-tracker-backup

echo "Done. Open https://$DOMAIN"
