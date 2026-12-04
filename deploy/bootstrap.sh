#!/usr/bin/env bash
# One-command install on a fresh VPS (Ubuntu or OpenCloudOS/CentOS), pasted into the server's web terminal:
#   curl -fsSL https://raw.githubusercontent.com/drkalaf1980/china-tracker-app/main/deploy/bootstrap.sh | sudo bash -s app.alnilealmotaheda.com
# Asks for the PINs, then runs deploy/install.sh in the background (systemd-run), so a dropped
# web terminal does not stop it. Safe to run again: it re-attaches to a running install or resumes.
# Log: /var/log/china-tracker-install.log
set -euo pipefail
DOMAIN="${1:?usage: bootstrap.sh <domain>}"
REPO_TARBALL="${REPO_TARBALL:-https://github.com/drkalaf1980/china-tracker-app/archive/refs/heads/main.tar.gz}"
SRC=/opt/china-tracker-src
LOG=/var/log/china-tracker-install.log
UNIT=china-tracker-install
ENV_FILE=/etc/china-tracker.env

[ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }

follow() {
  echo "==> Installing in the background. If the terminal disconnects, just run the same command again."
  tail -n +1 -f "$LOG" & TP=$!
  while systemctl is-active --quiet "$UNIT"; do sleep 2; done
  sleep 1; kill "$TP" 2>/dev/null || true
  if tail -n 5 "$LOG" | grep -q "INSTALL_OK"; then
    echo "✅ Finished. Open https://$DOMAIN"
  else
    echo "⚠️ The install stopped with an error. Send a screenshot of the lines above."
  fi
}

# Already running (e.g. after a terminal reconnect)? Just show its progress.
if systemctl is-active --quiet "$UNIT"; then follow; exit 0; fi

if [ ! -f "$ENV_FILE" ]; then
  read -rsp "Choose a PIN for Dr. Mahmoud: " OWNER_PIN < /dev/tty; echo
  read -rsp "Choose a PIN for the agent: " AGENT_PIN < /dev/tty; echo
  read -rsp "Anthropic API key for the AI assistant (leave empty to turn the assistant off): " ANTHROPIC_API_KEY < /dev/tty; echo
  umask 077
  cat > "$ENV_FILE" <<EOF
OWNER_PIN=$OWNER_PIN
AGENT_PIN=$AGENT_PIN
PORT=8080
DATA_DIR=/var/lib/china-tracker
APP_TZ=Africa/Cairo
REMINDER_HOUR=9
ANTHROPIC_API_KEY=$ANTHROPIC_API_KEY
EOF
  chmod 600 "$ENV_FILE"; umask 022
fi

echo "==> Downloading the app"
rm -rf "$SRC"; mkdir -p "$SRC"
curl -fsSL "$REPO_TARBALL" | tar -xz -C "$SRC" --strip-components=1

: > "$LOG"
systemctl reset-failed "$UNIT" 2>/dev/null || true
systemd-run --quiet --unit="$UNIT" --working-directory="$SRC" \
  /bin/bash -c "bash deploy/install.sh '$DOMAIN' >> '$LOG' 2>&1 && echo INSTALL_OK >> '$LOG'"
follow
