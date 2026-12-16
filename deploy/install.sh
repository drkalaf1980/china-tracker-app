#!/usr/bin/env bash
# One-time install of the China purchase tracker on a Linux VPS.
# Works on Ubuntu/Debian (apt) and OpenCloudOS/CentOS/RHEL/Rocky (dnf/yum).
# Run as root from the app folder:  sudo bash deploy/install.sh app.example.com
# The domain must already point (A record) to this server's IP.
set -euo pipefail

DOMAIN="${1:?usage: install.sh <domain>}"
APP_DIR=/opt/china-tracker
DATA_DIR=/var/lib/china-tracker
SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CADDY_VERSION=2.8.4
UPDATE_REPO="${UPDATE_REPO:-drkalaf1980/china-tracker-app}"
# sudo on RHEL-family systems leaves /usr/local/bin out of PATH
export PATH=/usr/local/bin:/usr/local/sbin:$PATH
[ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }

case "$(uname -m)" in
  x86_64) NODE_ARCH=x64; GO_ARCH=amd64 ;;
  aarch64|arm64) NODE_ARCH=arm64; GO_ARCH=arm64 ;;
  *) echo "Unsupported CPU: $(uname -m)"; exit 1 ;;
esac

if command -v apt-get >/dev/null; then PM="apt-get"; elif command -v dnf >/dev/null; then PM="dnf"; else PM="yum"; fi
export DEBIAN_FRONTEND=noninteractive
APT="apt-get -o DPkg::Lock::Timeout=600"
pm_install() { if [ "$PM" = apt-get ]; then $APT update -y && $APT install -y "$@"; else $PM install -y "$@"; fi; }
# Finish any package install that a previous, interrupted run left half done
[ "$PM" = apt-get ] && dpkg --configure -a || true

echo "==> Basic tools"
pm_install curl tar gzip ca-certificates iproute2 2>/dev/null || pm_install curl tar gzip ca-certificates iproute

# ---- swap: small servers (1 GB RAM) need it for npm and the app ----
if [ "$(swapon --show --noheadings | wc -l)" = 0 ]; then
  echo "==> Adding 2 GB swap"
  rm -f /swapfile
  (fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048) 2>/dev/null
  chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# ---- Node.js 22 (official binary, checksum-verified; same on every distro) ----
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  echo "==> Installing Node.js 22"
  BASE=https://nodejs.org/dist/latest-v22.x
  LINE=$(curl -fsSL "$BASE/SHASUMS256.txt" | grep " node-v22\.[0-9.]*-linux-$NODE_ARCH\.tar\.gz$")
  SUM=${LINE%% *}; FILE=${LINE##* }
  TMP=$(mktemp -d); curl -fsSL --retry 3 "$BASE/$FILE" -o "$TMP/$FILE"
  echo "$SUM  $TMP/$FILE" | sha256sum -c -
  tar -xzf "$TMP/$FILE" -C /usr/local --strip-components=1
  rm -rf "$TMP"
fi
NODE_BIN=$(command -v node)

# ---- Is another web server already on 80/443? Then don't install Caddy ----
USE_CADDY=1
if ss -ltnp 2>/dev/null | grep -E ':(80|443)\s' | grep -vq caddy; then
  USE_CADDY=0
  echo "!! Port 80/443 is already used by another web server. Caddy will NOT be installed."
  echo "!! The app will run on 127.0.0.1:8080; add the reverse-proxy snippet from DEPLOY.md to your existing server."
fi

echo "==> Copying app to $APP_DIR"
NOLOGIN=$(command -v nologin || echo /sbin/nologin)
id -u tracker >/dev/null 2>&1 || useradd --system --home-dir "$DATA_DIR" --shell "$NOLOGIN" tracker
mkdir -p "$APP_DIR" "$DATA_DIR"
cp -r "$SRC_DIR/server.js" "$SRC_DIR/ai.js" "$SRC_DIR/push.js" "$SRC_DIR/sheet.js" "$SRC_DIR/package.json" "$SRC_DIR/package-lock.json" "$SRC_DIR/public" "$APP_DIR/"
if [ -f "$SRC_DIR/VERSION" ]; then cp "$SRC_DIR/VERSION" "$APP_DIR/VERSION"; else rm -f "$APP_DIR/VERSION"; fi
echo "$DOMAIN" > /etc/china-tracker.domain
(cd "$APP_DIR" && npm ci --omit=dev --no-audit --no-fund)
chown -R tracker:tracker "$DATA_DIR"
chmod 750 "$DATA_DIR"

ENV_FILE=/etc/china-tracker.env
if [ ! -f "$ENV_FILE" ]; then
  [ -t 0 ] || { echo "No $ENV_FILE and no terminal to ask for PINs. Run deploy/bootstrap.sh instead."; exit 1; }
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

echo "==> Creating app service"
cat > /etc/systemd/system/china-tracker.service <<EOF
[Unit]
Description=China purchase tracker
After=network.target

[Service]
EnvironmentFile=$ENV_FILE
WorkingDirectory=$APP_DIR
ExecStart=$NODE_BIN --no-warnings $APP_DIR/server.js
User=tracker
Restart=always
# Sandbox: the app can only write its own data folder
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$DATA_DIR
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now china-tracker
systemctl restart china-tracker

if [ "$USE_CADDY" = 1 ]; then
  echo "==> HTTPS with Caddy for $DOMAIN"
  if ! command -v caddy >/dev/null; then
    TMP=$(mktemp -d)
    curl -fsSL "https://github.com/caddyserver/caddy/releases/download/v$CADDY_VERSION/caddy_${CADDY_VERSION}_linux_$GO_ARCH.tar.gz" | tar -xz -C "$TMP" caddy
    install -m 755 "$TMP/caddy" /usr/local/bin/caddy && rm -rf "$TMP"
  fi
  id -u caddy >/dev/null 2>&1 || useradd --system --home-dir /var/lib/caddy --create-home --shell "$NOLOGIN" caddy
  mkdir -p /etc/caddy
  cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
  encode zstd gzip
  request_body {
    max_size 210MB
  }
  reverse_proxy 127.0.0.1:8080
}
EOF
  cat > /etc/systemd/system/caddy.service <<EOF
[Unit]
Description=Caddy web server
After=network-online.target
Wants=network-online.target

[Service]
User=caddy
Group=caddy
ExecStart=$(command -v caddy) run --environ --config /etc/caddy/Caddyfile
ExecReload=$(command -v caddy) reload --config /etc/caddy/Caddyfile --force
Environment=XDG_DATA_HOME=/var/lib/caddy XDG_CONFIG_HOME=/var/lib/caddy
AmbientCapabilities=CAP_NET_BIND_SERVICE
Restart=on-failure

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable --now caddy
  systemctl restart caddy
  # Open the OS firewall too, if one is running (the cloud console firewall is separate)
  if command -v firewall-cmd >/dev/null && systemctl is-active --quiet firewalld; then
    firewall-cmd --permanent --add-service=http --add-service=https && firewall-cmd --reload
  elif command -v ufw >/dev/null && ufw status | grep -q active; then
    ufw allow 80/tcp && ufw allow 443/tcp
  fi
fi

echo "==> In-app update button"
# The app (user tracker) cannot run anything as root. It only creates the file update-request;
# a root systemd path unit sees it and runs this fixed script, which installs the latest main
# branch from GitHub with this same installer (data, settings and PINs are kept).
cat > /usr/local/bin/china-tracker-update <<'UPD'
#!/usr/bin/env bash
set -uo pipefail
export PATH=/usr/local/bin:/usr/local/sbin:/usr/bin:/bin:/usr/sbin:/sbin
D=/var/lib/china-tracker
rm -f "$D/update-request"
echo running > "$D/update-state"
exec > "$D/update.log" 2>&1
echo "Update started $(date -Is)"
REPO=__REPO__
DOMAIN=$(cat /etc/china-tracker.domain 2>/dev/null)
[ -n "$DOMAIN" ] || { echo "No domain saved"; echo failed > "$D/update-state"; exit 1; }
SHA=$(curl -fsSL --retry 3 -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$REPO/commits/main") || SHA=""
REF=${SHA:-main}
WORK=$(mktemp -d)
if curl -fsSL --retry 3 "https://github.com/$REPO/archive/$REF.tar.gz" | tar -xz -C "$WORK" --strip-components=1; then
  [ -n "$SHA" ] && echo "$SHA" > "$WORK/VERSION"
  if (cd "$WORK" && bash deploy/install.sh "$DOMAIN" < /dev/null); then echo ok > "$D/update-state"; echo "UPDATE_OK"; else echo failed > "$D/update-state"; fi
else
  echo "Download failed"; echo failed > "$D/update-state"
fi
rm -rf "$WORK"
UPD
sed -i "s|__REPO__|$UPDATE_REPO|" /usr/local/bin/china-tracker-update
chmod 755 /usr/local/bin/china-tracker-update
cat > /etc/systemd/system/china-tracker-update.service <<EOF
[Unit]
Description=Update the China tracker from GitHub (started from the app)
[Service]
Type=oneshot
ExecStart=/usr/local/bin/china-tracker-update
TimeoutStartSec=1200
EOF
cat > /etc/systemd/system/china-tracker-update.path <<EOF
[Unit]
Description=Watch for an update request from the China tracker app
[Path]
PathExists=$DATA_DIR/update-request
Unit=china-tracker-update.service
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now china-tracker-update.path

echo "==> Server protection (fail2ban for SSH, automatic security updates)"
if [ "$PM" = apt-get ]; then
  $APT install -y fail2ban unattended-upgrades >/dev/null 2>&1 || echo "!! could not install fail2ban/unattended-upgrades"
  printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
else
  $PM install -y epel-release >/dev/null 2>&1 || true
  $PM install -y fail2ban dnf-automatic >/dev/null 2>&1 || echo "!! could not install fail2ban"
  systemctl enable --now dnf-automatic-install.timer >/dev/null 2>&1 || true
fi
if [ -d /etc/fail2ban ]; then
  mkdir -p /etc/fail2ban/jail.d
  # Ban an address for 1 hour after 5 failed SSH logins in 10 minutes.
  # Private/Tencent internal ranges are never banned (the cloud web terminal connects from them).
  cat > /etc/fail2ban/jail.d/china-tracker.local <<EOF
[DEFAULT]
ignoreip = 127.0.0.1/8 ::1 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10 169.254.0.0/16
[sshd]
enabled = true
maxretry = 5
findtime = 10m
bantime = 1h
EOF
  systemctl enable fail2ban >/dev/null 2>&1 || true
  systemctl restart fail2ban || echo "!! fail2ban did not start"
fi

echo "==> Daily backup of the data folder (kept 14 days)"
cat > /usr/local/bin/china-tracker-backup <<EOF
#!/bin/sh
mkdir -p /var/backups/china-tracker && chmod 700 /var/backups/china-tracker
tar -czf /var/backups/china-tracker/data-\$(date +%F).tgz -C $DATA_DIR .
find /var/backups/china-tracker -name 'data-*.tgz' -mtime +14 -delete
EOF
chmod +x /usr/local/bin/china-tracker-backup
cat > /etc/systemd/system/china-tracker-backup.service <<EOF
[Unit]
Description=Back up the China tracker data
[Service]
Type=oneshot
ExecStart=/usr/local/bin/china-tracker-backup
EOF
cat > /etc/systemd/system/china-tracker-backup.timer <<EOF
[Unit]
Description=Daily backup of the China tracker data
[Timer]
OnCalendar=daily
Persistent=true
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now china-tracker-backup.timer

sleep 2
if curl -s http://127.0.0.1:8080/api/me | grep -q login; then
  echo "✅ App is running."
else
  echo "⚠️ App did not answer yet. Check: journalctl -u china-tracker -n 50"
fi
echo "Done. Open https://$DOMAIN (the HTTPS certificate can take a minute the first time)."
echo "If it does not open: allow TCP 80 AND 443 in your cloud console firewall (Tencent Lighthouse opens only 80 by default for some images)."
