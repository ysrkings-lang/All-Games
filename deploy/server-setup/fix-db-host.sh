#!/usr/bin/env bash
# Runs ON THE VPS (sent by deploy/fix-backup-host.ps1). Replaces the saved DATABASE_HOST / DATABASE_USER in the server .env with the Session pooler values,
# then makes one real backup. No password is read or printed.
set -u
APP=/var/www/jsk-rummy; BK=/root/jsk-backup; OUT=/root/jsk-db-backups
cp -a "$APP/.env" "$APP/.env.bak-hostfix-$(date +%Y%m%d-%H%M)"
sed -i -e '/^DATABASE_HOST=/d' -e '/^DATABASE_USER=/d' "$APP/.env"
[ -n "$(tail -c1 "$APP/.env")" ] && echo >> "$APP/.env"
printf 'DATABASE_HOST="aws-0-ap-southeast-1.pooler.supabase.com"\nDATABASE_USER="postgres.dpxyebvfefpcaufdrqoi"\n' >> "$APP/.env"
chmod 600 "$APP/.env"
echo "saved: DATABASE_HOST=<pooler host>, DATABASE_USER=<pooler user>; DB_PASSWORD present: $(grep -c '^DB_PASSWORD=.' "$APP/.env")"
# the installed backup script stopped silently when an optional setting (like DATABASE_PORT) is absent: a missing name must not end it
sed -i 's/grep -E "^$1=" "$ENV_FILE" | tail/{ grep -E "^$1=" "$ENV_FILE" || true; } | tail/' "$BK/db-backup.sh"
echo "script patched: $(grep -c '|| true; } | tail' "$BK/db-backup.sh") (1 = yes)"
echo "=== REAL backup"
if "$BK/db-backup.sh"; then
  for f in $(ls -t "$OUT"/jsk-db-*.sql.gz | head -n1) $(ls -t "$OUT"/jsk-auth-*.sql.gz | head -n1); do gzip -t "$f" && printf 'valid gzip: %s  %s bytes\n' "$(basename "$f")" "$(stat -c %s "$f")"; done
  tail -n 2 "$OUT/backup.log"
else
  echo "BACKUP FAILED:"; tail -n 3 "$OUT/backup.log"
fi
echo "=== is a database server installed here?"
echo "running postgres processes (server): $(pgrep -c -x postgres || true)   clusters: $(pg_lsclusters 2>/dev/null | tail -n +2 | wc -l)   (0 and 0 = none; the 2 earlier was only the empty service templates from the client package)"
echo "=== done"
