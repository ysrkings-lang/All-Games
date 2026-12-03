#!/usr/bin/env bash
# Runs ON THE VPS as root (sent by deploy/server-setup.ps1), from a terminal you are typing in. Safe to run again. Two jobs:
#   1. PM2: the project's ecosystem.config.cjs (with jsk-worker) on the server, the worker managed by PM2, boot-safety shown. Skipped when it is already done.
#   2. Backups: pg_dump (only the small CLIENT tool: the database stays in Supabase), asks you for the Supabase host / password if the server's .env lacks them
#      (you type them; the password is hidden; nothing is printed or logged), one real backup, 03:30 Indian time schedule, keep 14 days.
# It prints names and sizes only, never a password or a key.
set -u
APP=/var/www/jsk-rummy; SRC=/root/jsk-setup; BK=/root/jsk-backup; OUT=/root/jsk-db-backups; TS=$(date +%Y%m%d-%H%M)
say() { echo; echo "=== $*"; }

say "1. PM2: ecosystem file and the worker"
cd "$APP" || { echo "FAILED: $APP does not exist"; exit 1; }
if cmp -s <(tr -d '\r' < ecosystem.config.cjs) <(tr -d '\r' < "$SRC/ecosystem.config.cjs") && pm2 describe jsk-worker 2>/dev/null | grep -q online; then
  echo "already set up: the server's ecosystem file equals the project's, and jsk-worker is online under PM2 (nothing to change)"
else
  cp -a ecosystem.config.cjs "ecosystem.config.cjs.bak-$TS" && echo "old file kept as $APP/ecosystem.config.cjs.bak-$TS"
  diff <(tr -d '\r' < ecosystem.config.cjs) <(tr -d '\r' < "$SRC/ecosystem.config.cjs") && echo "(the files were already the same)"
  install -m 644 "$SRC/ecosystem.config.cjs" ecosystem.config.cjs
  pm2 delete jsk-worker >/dev/null 2>&1 && echo "stopped and removed the hand-started jsk-worker"
  pm2 start ecosystem.config.cjs --only jsk-worker
fi
pm2 save >/dev/null
pm2 status
echo "systemd unit pm2-root: enabled=$(systemctl is-enabled pm2-root 2>&1) active=$(systemctl is-active pm2-root 2>&1)  (it runs 'pm2 resurrect' at boot; inactive now is normal while PM2 was started by hand)"
if [ "$(systemctl is-enabled pm2-root 2>/dev/null)" != "enabled" ]; then pm2 startup systemd -u root --hp /root 2>&1 | tail -n 3; pm2 save >/dev/null; echo "after pm2 startup: enabled=$(systemctl is-enabled pm2-root 2>&1)"; fi
echo "apps saved for the next boot (/root/.pm2/dump.pm2): $(grep -o '"name": *"[^"]*"' /root/.pm2/dump.pm2 | sed 's/"name": *//' | sort -u | tr '\n' ' ')"

say "2. Backups"
# the install that was interrupted last time must not leave the package system half-done
dpkg --configure -a >/dev/null 2>&1; DEBIAN_FRONTEND=noninteractive apt-get -f install -y -qq >/dev/null 2>&1
mkdir -p "$BK" "$OUT" && cp "$SRC/db-backup.sh" "$SRC/config-backup.sh" "$BK/" && sed -i 's/\r$//' "$BK"/*.sh && chmod 700 "$BK"/*.sh && echo "scripts installed in $BK"
MISSING=0
ask_env() {  # name, what to type, 1 = hidden
  local n="$1" label="$2" secret="$3" v=""
  if grep -qE "^$n=.+" "$APP/.env" 2>/dev/null; then echo "$APP/.env has $n: yes"; return; fi
  echo "$APP/.env has $n: NO"
  if [ ! -r /dev/tty ]; then MISSING=1; return; fi
  if [ "$secret" = 1 ]; then read -r -s -p "Type $label (hidden; press Enter): " v < /dev/tty; echo; else read -r -p "Type $label: " v < /dev/tty; fi
  case "$v" in ''|*\"*|*\\*) echo "NOT saved ($n was empty, or contains a quote or backslash: use a simpler one)"; MISSING=1; return;; esac
  [ -f "$APP/.env.bak-$TS" ] || cp -a "$APP/.env" "$APP/.env.bak-$TS"
  [ -n "$(tail -c1 "$APP/.env")" ] && echo >> "$APP/.env"
  printf '%s="%s"\n' "$n" "$v" >> "$APP/.env"; chmod 600 "$APP/.env"; echo "saved $n (value not shown)"
}
ask_env DATABASE_HOST "the database HOST from Supabase > Connect (for example db.xxxx.supabase.co, or the Session pooler host aws-...pooler.supabase.com)" 0
ask_env DB_PASSWORD "your Supabase DATABASE password" 1
if ! grep -qE "^DATABASE_USER=.+" "$APP/.env" 2>/dev/null && [ -r /dev/tty ]; then
  read -r -p "DATABASE_USER: press Enter for 'postgres' (direct host), or type postgres.dpxyebvfefpcaufdrqoi if you use the Session pooler: " U < /dev/tty
  case "$U" in ''|*[!A-Za-z0-9._-]*) echo "using the default user 'postgres'";; *) [ -n "$(tail -c1 "$APP/.env")" ] && echo >> "$APP/.env"; printf 'DATABASE_USER="%s"\n' "$U" >> "$APP/.env"; echo "saved DATABASE_USER=$U";; esac
fi
H=$(grep -E '^DATABASE_HOST=' "$APP/.env" 2>/dev/null | tail -n1 | cut -d= -f2- | tr -d "\"'\r")
if [ -n "$H" ]; then if getent ahostsv4 "$H" >/dev/null 2>&1; then echo "the database host has an IPv4 address: reachable from this server"; else echo "WARNING: that host has only an IPv6 address; if this server has no IPv6 the backup says 'Network is unreachable': use the Session pooler host instead"; fi; fi

if ! command -v pg_dump >/dev/null 2>&1 || [ "$(pg_dump --version 2>/dev/null | grep -oE '[0-9]+' | head -n1)" -lt 15 ] 2>/dev/null; then
  echo "installing the PostgreSQL CLIENT tools (pg_dump). No database server is installed."
  apt-get update -qq >/dev/null 2>&1; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql-client >/dev/null 2>&1
  PGV=$(pg_dump --version 2>/dev/null | grep -oE '[0-9]+' | head -n1); PGV=${PGV:-0}
  if [ "$PGV" -lt 15 ]; then
    echo "pg_dump is version $PGV; Supabase needs 15 or newer: adding the official PostgreSQL download source (apt.postgresql.org) and installing the client 17"
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql-common >/dev/null 2>&1
    /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y >/dev/null 2>&1; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql-client-17 >/dev/null 2>&1
  fi
fi
echo "pg_dump: $(pg_dump --version 2>&1)   |   a database SERVER on this machine: $(systemctl list-unit-files 2>/dev/null | grep -c '^postgresql@\|^postgresql.service') (0 = none)"

if [ "$MISSING" = "1" ]; then
  echo "STOPPED before the backup: DATABASE_HOST / DB_PASSWORD are still missing. Run this setup again and type them when asked."
else
  say "dry run"; DRY_RUN=1 "$BK/db-backup.sh"
  say "REAL backup"
  if "$BK/db-backup.sh"; then
    echo "--- files now in $OUT:"; ls -la --time-style=+%Y-%m-%d_%H:%M "$OUT" | awk 'NR>1 && $9 != "" {printf "%10s bytes  %s  %s\n", $5, $6, $7}'
    for f in $(ls -t "$OUT"/jsk-db-*.sql.gz | head -n1) $(ls -t "$OUT"/jsk-auth-*.sql.gz | head -n1); do gzip -t "$f" && echo "valid gzip: $(basename "$f")"; done
    echo "--- backup.log (last 3):"; tail -n 3 "$OUT/backup.log"
  else
    echo "THE BACKUP FAILED (reason above). 'Network is unreachable' means the direct host is IPv6-only: use the Session pooler host."
    tail -n 3 "$OUT/backup.log" 2>/dev/null
  fi
  say "server settings backup (once)"; "$BK/config-backup.sh" 2>&1 | tail -n 3
fi

say "schedule: every night 03:30 Indian time, config copy on Sundays"
TZN=$(timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone 2>/dev/null || echo UTC)
case "$TZN" in
  Asia/Kolkata|Asia/Calcutta) L1="30 3 * * *"; L2="45 3 * * 0"; PRE="";;
  UTC|Etc/UTC|Etc/UCT|Universal) L1="0 22 * * *"; L2="15 22 * * 0"; PRE="";;
  *) L1="30 3 * * *"; L2="45 3 * * 0"; PRE="CRON_TZ=Asia/Kolkata";;
esac
echo "server time zone: $TZN"
( crontab -l 2>/dev/null | grep -v -e '/root/jsk-backup/' -e '^CRON_TZ=Asia/Kolkata # jsk-backup'
  [ -n "$PRE" ] && echo "$PRE # jsk-backup"
  echo "$L1 $BK/db-backup.sh >> $OUT/cron.log 2>&1"
  echo "$L2 $BK/config-backup.sh >> $OUT/cron.log 2>&1" ) | crontab -
crontab -l | grep -e jsk-backup -e CRON_TZ
echo "keep: 14 days (KEEP_DAYS default in db-backup.sh)"
echo; echo "=== done"
rm -rf "$SRC"
