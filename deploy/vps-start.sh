#!/usr/bin/env bash
# Starts JSK Rummy with PM2 and adds the yeedigames.com Nginx site.
# Safe for yeediaimarket.com: its Nginx file is never edited; Nginx is reloaded only if `nginx -t` passes.
set -u
APP=/var/www/jsk-rummy
SITE=/etc/nginx/sites-available/yeedigames.com
LINK=/etc/nginx/sites-enabled/yeedigames.com

echo "== 1. Start the game with PM2"
cd "$APP" || exit 1
chown -R root:root "$APP"
pm2 delete jsk-rummy >/dev/null 2>&1 || true
pm2 start ecosystem.config.cjs || exit 1
for i in $(seq 1 15); do curl -s -o /dev/null --max-time 2 http://127.0.0.1:3100/ && break; sleep 1; done
echo "game on 127.0.0.1:3100 -> HTTP $(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:3100/)"
pm2 list

echo "== 2. Keep it running after reboots"
pm2 save
pm2 startup systemd -u root --hp /root | tail -2

echo "== 3. Add the yeedigames.com Nginx site (separate file)"
cp "$APP/nginx-yeedigames.com.conf" "$SITE"
ln -sf "$SITE" "$LINK"
if nginx -t; then
  systemctl reload nginx
  echo "Nginx reloaded (no downtime)."
else
  echo "Nginx test FAILED - removing the new site so nothing changes."
  rm -f "$LINK"
  nginx -t && echo "Nginx is back to how it was."
fi

echo "== 4. Check both sites on this server"
echo "yeediaimarket.com -> HTTP $(curl -sk -o /dev/null -w '%{http_code}' --max-time 10 --resolve yeediaimarket.com:443:127.0.0.1 https://yeediaimarket.com/)"
echo "yeedigames.com    -> HTTP $(curl -s -o /dev/null -w '%{http_code}' --max-time 10 --resolve yeedigames.com:80:127.0.0.1 http://yeedigames.com/)"
