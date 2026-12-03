#!/usr/bin/env bash
# Runs on the VPS. Swaps in the new build of JSK Rummy and restarts only the jsk-rummy process.
# Keeps /var/www/jsk-rummy/.env (secrets) and never touches yeediaimarket.com or its Nginx file.
set -u
STAGE=/root/jsk-upd
APP=/var/www/jsk-rummy
cd "$APP" || exit 1
[ -f .env ] || { echo "No .env in $APP - stopping, nothing changed."; exit 1; }
[ -d "$STAGE/.output" ] || { echo "New build missing - stopping."; exit 1; }
rm -rf .output.prev
mv .output .output.prev && mv "$STAGE/.output" .output || { echo "Swap failed - restoring."; rm -rf .output; mv .output.prev .output; exit 1; }
pm2 restart jsk-rummy --update-env
# the background worker runs from the same build folder: restart it too so it uses the new code (only if it is managed by PM2)
pm2 describe jsk-worker >/dev/null 2>&1 && pm2 restart jsk-worker --update-env
sleep 4
CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 http://127.0.0.1:3100/)
echo "game -> HTTP $CODE"
if [ "$CODE" != "200" ]; then
  echo "Game did not come up - rolling back to the previous build."
  rm -rf .output; mv .output.prev .output; pm2 restart jsk-rummy --update-env; pm2 describe jsk-worker >/dev/null 2>&1 && pm2 restart jsk-worker --update-env; sleep 4
  echo "after rollback -> HTTP $(curl -s -o /dev/null -w '%{http_code}' --max-time 8 http://127.0.0.1:3100/)"
fi
echo "yeediaimarket.com -> HTTP $(curl -sk -o /dev/null -w '%{http_code}' --max-time 10 --resolve yeediaimarket.com:443:127.0.0.1 https://yeediaimarket.com/)"
echo "webhook endpoint (expect 401 without a signature) -> HTTP $(curl -s -o /dev/null -w '%{http_code}' --max-time 8 -X POST -d '{}' http://127.0.0.1:3100/api/cbs-webhook)"
rm -rf "$STAGE"
