#!/usr/bin/env bash
# JSK database backup: pg_dump of the Supabase database, gzip, dated file names, keep 14 days.
#   /root/jsk-backup/db-backup.sh            real backup
#   DRY_RUN=1 /root/jsk-backup/db-backup.sh  shows the file names, the command (password hidden) and the old files it would delete; changes nothing
# Settings come from /var/www/jsk-rummy/.env (names only are used here; values are never printed):
#   DATABASE_HOST   the Supabase "Direct connection" or "Session pooler" host   DB_PASSWORD   the database password
#   optional: DATABASE_USER (default postgres), DATABASE_PORT (default 5432), DATABASE_NAME (default postgres),
#             TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID (a message is sent if the backup FAILS)
# Needs the postgresql-client package (pg_dump 15 or newer: Supabase runs Postgres 15/17).
set -euo pipefail
umask 077

APP_DIR="${APP_DIR:-/var/www/jsk-rummy}"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env}"
BACKUP_DIR="${BACKUP_DIR:-/root/jsk-db-backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
DRY_RUN="${DRY_RUN:-0}"
STAMP="${STAMP:-$(TZ=Asia/Kolkata date +%Y-%m-%d_%H%M)}"   # file names use Indian time
PUBLIC_FILE="$BACKUP_DIR/jsk-db-$STAMP.sql.gz"
AUTH_FILE="$BACKUP_DIR/jsk-auth-$STAMP.sql.gz"

# Reads ONE value from the .env file without running it (no `source`).
env_get() { [ -f "$ENV_FILE" ] || return 0; { grep -E "^$1=" "$ENV_FILE" || true; } | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'\$//" | tr -d '\r'; }

HOST="${DATABASE_HOST:-$(env_get DATABASE_HOST)}"
PASS="${DB_PASSWORD:-$(env_get DB_PASSWORD)}"
USER_="${DATABASE_USER:-$(env_get DATABASE_USER)}"; USER_="${USER_:-postgres}"
PORT="${DATABASE_PORT:-$(env_get DATABASE_PORT)}"; PORT="${PORT:-5432}"
NAME="${DATABASE_NAME:-$(env_get DATABASE_NAME)}"; NAME="${NAME:-postgres}"

notify_failure() {
  local token chat; token="${TELEGRAM_BOT_TOKEN:-$(env_get TELEGRAM_BOT_TOKEN)}"; chat="${TELEGRAM_CHAT_ID:-$(env_get TELEGRAM_CHAT_ID)}"
  if [ -n "$token" ] && [ -n "$chat" ] && command -v curl >/dev/null 2>&1; then
    curl -s -m 10 -o /dev/null "https://api.telegram.org/bot${token}/sendMessage" --data-urlencode "chat_id=${chat}" --data-urlencode "text=JSK database backup FAILED at $STAMP (see $BACKUP_DIR/backup.log)" || true
  fi
}

PUBLIC_CMD="pg_dump --host=$HOST --port=$PORT --username=$USER_ --dbname=$NAME --schema=public --no-owner --no-privileges"
AUTH_CMD="pg_dump --host=$HOST --port=$PORT --username=$USER_ --dbname=$NAME --data-only --table=auth.users --table=auth.identities --no-owner --no-privileges"

if [ "$DRY_RUN" = "1" ]; then
  echo "DRY RUN: nothing is written or deleted"
  echo "backup folder : $BACKUP_DIR"
  echo "public schema : $PUBLIC_FILE"
  echo "auth users    : $AUTH_FILE"
  echo "command 1     : PGPASSWORD=*** $PUBLIC_CMD | gzip > <public file>"
  echo "command 2     : PGPASSWORD=*** $AUTH_CMD | gzip > <auth file>"
  echo "keep          : $KEEP_DAYS days"
  echo "would delete  :"
  if [ -d "$BACKUP_DIR" ]; then find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'jsk-db-*.sql.gz' -o -name 'jsk-auth-*.sql.gz' \) -mtime +"$KEEP_DAYS" -print | sort; fi
  echo "end of dry run"
  exit 0
fi

mkdir -p "$BACKUP_DIR"; LOG="$BACKUP_DIR/backup.log"
log() { echo "$(TZ=Asia/Kolkata date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }
fail() { log "FAILED: $1"; rm -f "$PUBLIC_FILE" "$AUTH_FILE"; notify_failure; echo "backup failed: $1" >&2; exit 1; }

[ -n "$HOST" ] || fail "DATABASE_HOST is not set in $ENV_FILE"
[ -n "$PASS" ] || fail "DB_PASSWORD is not set in $ENV_FILE"
command -v pg_dump >/dev/null 2>&1 || fail "pg_dump is not installed (apt install postgresql-client)"

export PGPASSWORD="$PASS" PGSSLMODE=require
log "start $STAMP"
$PUBLIC_CMD | gzip -9 > "$PUBLIC_FILE" || fail "pg_dump of the public schema failed"
$AUTH_CMD   | gzip -9 > "$AUTH_FILE"   || fail "pg_dump of the auth users failed"
for f in "$PUBLIC_FILE" "$AUTH_FILE"; do
  gzip -t "$f" || fail "$f is not a valid gzip file"
  [ "$(stat -c %s "$f")" -gt 200 ] || fail "$f is empty"
done
log "ok $(basename "$PUBLIC_FILE") $(stat -c %s "$PUBLIC_FILE") bytes, $(basename "$AUTH_FILE") $(stat -c %s "$AUTH_FILE") bytes"

# keep 14 days
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'jsk-db-*.sql.gz' -o -name 'jsk-auth-*.sql.gz' \) -mtime +"$KEEP_DAYS" -print -delete | while read -r old; do log "deleted old $(basename "$old")"; done
echo "backup done: $PUBLIC_FILE"
