# Deployment guide (for the developer)

**Target:** Dr. Mahmoud's Hostinger VPS (Germany), at **https://app.alnilealmotaheda.com**.
The main domain may already host a website, so **do not touch the existing site**.

The app is a single Node.js 22 process. It uses built-in `node:sqlite` and stores everything (database and uploaded photos) in one data folder. Its only npm dependency is `@anthropic-ai/sdk`, used by the AI assistant.

## 1. DNS
In hPanel, go to Domains → DNS and add an **A record**: name `app`, value = the VPS IP. Wait until `ping app.alnilealmotaheda.com` resolves to the VPS.

## 2. Check what already runs on the VPS
```bash
ss -ltnp | grep -E ':(80|443)\s'      # is nginx/apache/another proxy already on 80/443?
cat /etc/os-release                    # Ubuntu/Debian expected
```

## 3. Upload and install
Copy `china-tracker-app.zip` to the server (e.g. `scp china-tracker-app.zip root@<VPS-IP>:/root/`), then:
```bash
cd /root && apt-get install -y unzip && unzip -o china-tracker-app.zip && cd china-tracker-app
sudo bash deploy/install.sh app.alnilealmotaheda.com
```
The script:
- installs Node.js 22
- copies the app to `/opt/china-tracker` and keeps data in `/var/lib/china-tracker`
- asks for two PINs (Dr. Mahmoud and the agent) and an optional Anthropic API key, and stores them in `/etc/china-tracker.env` (mode 600)
- creates the `china-tracker` systemd service on `127.0.0.1:8080`
- adds a daily backup to `/var/backups/china-tracker`, kept for 14 days
- **only if ports 80/443 are free:** installs Caddy with automatic HTTPS for the subdomain

## 4. If nginx (or another server) already uses 80/443
The script skips Caddy in that case. Add a server block for the subdomain and get a certificate:
```nginx
server {
    server_name app.alnilealmotaheda.com;
    client_max_body_size 30m;
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
```bash
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d app.alnilealmotaheda.com
```
For Apache, use `ProxyPass / http://127.0.0.1:8080/` in a vhost, then run certbot.
For a Hostinger panel template such as CloudPanel, add a reverse-proxy site pointing to `http://127.0.0.1:8080`.

## 5. Check
```bash
systemctl status china-tracker
curl -s localhost:8080/api/me        # expect {"error":"login"}
```
Open https://app.alnilealmotaheda.com and log in with each PIN.
On the phone, use "Add to Home Screen" to install it as an app.
Ask the agent in China to open it **without a VPN** and report the speed.

## AI assistant
- It is off until `ANTHROPIC_API_KEY` is set in `/etc/china-tracker.env`. Restart the service after setting it.
- Get the key at console.anthropic.com (Dr. Mahmoud's own account and billing).
- What it does:
  - translates chat messages (Arabic ⇄ English)
  - reads uploaded payment receipts and supplier cards, and flags payments to a person or amounts that don't match
  - compares warehouse photos with the original product photo
  - answers questions in the chat that start with `@مساعد` or `@ai`
- The model is `claude-opus-5-5`; override it with `AI_MODEL`.
- The server calls `api.anthropic.com` from Germany, so the phones in China never call it directly.

## Updating later
Replace the files in `/opt/china-tracker` (`server.js`, `ai.js`, `package*.json`, `public/`), run `npm ci --omit=dev` there, then run `systemctl restart china-tracker`. The data in `/var/lib/china-tracker` is kept.

## Changing PINs
Edit `/etc/china-tracker.env`, then run `systemctl restart china-tracker`.

## Cloud firewall (important)
The cloud provider's own firewall is separate from the server. Allow **TCP 80 and 443** there.
On Tencent Cloud Lighthouse: open the server, go to **Firewall**, then **Add rule** for HTTP(80) and HTTPS(443). If 443 is missing, the browser shows ERR_CONNECTION_REFUSED even though Caddy got its certificate.
Quick server check-and-fix: `curl -fsSL https://raw.githubusercontent.com/drkalaf1980/china-tracker-app/main/deploy/doctor.sh | sudo bash`
