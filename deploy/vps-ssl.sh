#!/usr/bin/env bash
# Adds free HTTPS (Let's Encrypt) for yeedigames.com ONLY.
# certbot edits only the yeedigames.com Nginx file; yeediaimarket.com's file and certificate are not touched.
# Nginx is reloaded only if `nginx -t` passes.
set -u
echo "== Before: Nginx config test"
nginx -t || { echo "Nginx test failed BEFORE changes - stopping."; exit 1; }

echo "== Backup Nginx config"
tar czf /root/nginx-backup-before-ssl-$(date +%F-%H%M).tgz /etc/nginx && echo "backup saved"

echo "== Get certificate for yeedigames.com + www (no email registered)"
certbot --nginx -d yeedigames.com -d www.yeedigames.com \
  --non-interactive --agree-tos --register-unsafely-without-email --redirect

echo "== After: Nginx config test"
if nginx -t; then
  systemctl reload nginx
  echo "Nginx reloaded."
else
  echo "Nginx test FAILED after certbot - restoring the yeedigames.com site from the package."
  cp /var/www/jsk-rummy/nginx-yeedigames.com.conf /etc/nginx/sites-available/yeedigames.com
  nginx -t && systemctl reload nginx
fi

echo "== Auto-renewal timer"
systemctl is-active certbot.timer 2>/dev/null || echo "(certbot renews via cron/other)"
certbot certificates 2>/dev/null | grep -E "Certificate Name|Domains|Expiry"

echo "== Check both sites over HTTPS"
echo "yeedigames.com    -> HTTP $(curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://yeedigames.com/)"
echo "yeediaimarket.com -> HTTP $(curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://yeediaimarket.com/)"
