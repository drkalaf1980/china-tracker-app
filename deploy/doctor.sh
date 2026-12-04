#!/usr/bin/env bash
# Quick check-and-fix for the China tracker server. Run:
#   curl -fsSL https://raw.githubusercontent.com/drkalaf1980/china-tracker-app/main/deploy/doctor.sh | sudo bash
export PATH=/usr/local/bin:/usr/local/sbin:$PATH
T="timeout 15"
DOMAIN=$(awk 'NF && $1 !~ /^#/ {print $1; exit}' /etc/caddy/Caddyfile 2>/dev/null)
echo "== domain: ${DOMAIN:-none}"
if command -v ufw >/dev/null && ufw status | grep -q active; then $T ufw allow 80/tcp >/dev/null; $T ufw allow 443/tcp >/dev/null; echo "== ufw: 80/443 allowed"; else echo "== ufw: off"; fi
$T systemctl restart china-tracker caddy; sleep 6
echo "== services: app=$(systemctl is-active china-tracker) caddy=$(systemctl is-active caddy)"
echo "== listening:"; ss -ltnp | grep -E ':(80|443|8080)\s' | awk '{print "   " $4, $6}' | sed 's/users:((//; s/,pid.*//'
echo "== app local:   $(curl -s -m 10 -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/api/me)"
echo "== https local: $(curl -s -m 10 -o /dev/null -w '%{http_code}' --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/")"
IP=$(curl -s -m 5 http://metadata.tencentyun.com/latest/meta-data/public-ipv4 2>/dev/null)
[ -n "$IP" ] && echo "== https public ($IP): $(curl -s -m 10 -o /dev/null -w '%{http_code}' --resolve "$DOMAIN:443:$IP" "https://$DOMAIN/")"
echo "== memory: $(free -m | awk '/Mem/{print $3"/"$2" MB used"}')"
echo "== caddy errors:"; journalctl -u caddy -n 200 --no-pager 2>/dev/null | grep -E '"level":"(error|fatal)"|Main process exited|Killed|oom' | tail -n 4 | cut -c1-220
