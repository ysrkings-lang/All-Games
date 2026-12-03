#!/usr/bin/env bash
# JSK server configuration backup: copies the Nginx site file, ecosystem.config.cjs and a .env TEMPLATE (variable NAMES only, never values)
# to /root/jsk-config-backup.
#   /root/jsk-backup/config-backup.sh              real copy
#   DRY_RUN=1 /root/jsk-backup/config-backup.sh    shows what would be copied
set -euo pipefail
umask 077
APP_DIR="${APP_DIR:-/var/www/jsk-rummy}"
OUT_DIR="${OUT_DIR:-/root/jsk-config-backup}"
NGINX_SITE="${NGINX_SITE:-/etc/nginx/sites-available/yeedigames.com}"
NGINX_EXTRA="${NGINX_EXTRA:-/etc/nginx/conf.d/yeedigames-limits.conf /etc/nginx/snippets/yeedigames-security.conf}"
ECOSYSTEM="${ECOSYSTEM:-$APP_DIR/ecosystem.config.cjs}"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env}"
DRY_RUN="${DRY_RUN:-0}"

echo "$([ "$DRY_RUN" = 1 ] && echo 'DRY RUN: nothing is written' || echo 'copying')"
echo "output folder : $OUT_DIR"
echo "nginx site    : $NGINX_SITE -> $OUT_DIR/nginx/$(basename "$NGINX_SITE")"
for f in $NGINX_EXTRA; do echo "nginx extra   : $f -> $OUT_DIR/nginx/$(basename "$f")"; done
echo "pm2 file      : $ECOSYSTEM -> $OUT_DIR/$(basename "$ECOSYSTEM")"
echo "env template  : $ENV_FILE -> $OUT_DIR/env.template  (names only, no values)"
[ "$DRY_RUN" = "1" ] && { echo "end of dry run"; exit 0; }

mkdir -p "$OUT_DIR/nginx"
copy() { if [ -f "$1" ]; then cp -a "$1" "$2"; else echo "skipped (not found): $1"; fi; }
copy "$NGINX_SITE" "$OUT_DIR/nginx/$(basename "$NGINX_SITE")"
for f in $NGINX_EXTRA; do copy "$f" "$OUT_DIR/nginx/$(basename "$f")"; done
copy "$ECOSYSTEM" "$OUT_DIR/$(basename "$ECOSYSTEM")"
if [ -f "$ENV_FILE" ]; then
  { echo "# Names only. Fill the values in from your password manager / Supabase / Telegram / payment dashboards."; \
    grep -E '^[A-Za-z_][A-Za-z0-9_]*=' "$ENV_FILE" | sed -E 's/^([A-Za-z_][A-Za-z0-9_]*)=.*/\1=/'; } > "$OUT_DIR/env.template"
else echo "skipped (not found): $ENV_FILE"; fi
date -u '+saved %Y-%m-%d %H:%M UTC' > "$OUT_DIR/SAVED_AT.txt"
echo "done: $OUT_DIR"
ls -la "$OUT_DIR"
