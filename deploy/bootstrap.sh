#!/usr/bin/env bash
# One-command install on a fresh VPS (Ubuntu or OpenCloudOS/CentOS), pasted into the server's web terminal:
#   curl -fsSL https://raw.githubusercontent.com/drkalaf1980/china-tracker-app/main/deploy/bootstrap.sh | sudo bash -s app.alnilealmotaheda.com
# Downloads the app from its repository and runs deploy/install.sh.
set -euo pipefail
DOMAIN="${1:?usage: bootstrap.sh <domain>}"
REPO_TARBALL="${REPO_TARBALL:-https://github.com/drkalaf1980/china-tracker-app/archive/refs/heads/main.tar.gz}"

[ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }
if ! command -v tar >/dev/null; then
  if command -v apt-get >/dev/null; then apt-get update -y && apt-get install -y tar gzip; else (command -v dnf >/dev/null && dnf install -y tar gzip) || yum install -y tar gzip; fi
fi
WORK=$(mktemp -d)
curl -fsSL "$REPO_TARBALL" | tar -xz -C "$WORK" --strip-components=1
cd "$WORK"
# install.sh asks for the PINs, so reconnect its input to the terminal
bash deploy/install.sh "$DOMAIN" < /dev/tty
