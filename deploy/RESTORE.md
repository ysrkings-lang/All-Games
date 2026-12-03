# Restore: database and server

Read all of it before you start. **Never restore into the live database to "test".** Practise on a new, empty scratch Supabase project first (free to create).

You need: a dump from `/root/jsk-db-backups` (`jsk-db-...sql.gz` and `jsk-auth-...sql.gz`, see `deploy/BACKUP.md`), and `psql` on some computer (on the VPS: `apt-get install -y postgresql-client`).

## A. Restore the database into a NEW Supabase project

1. Create the project: https://supabase.com/dashboard → **New project** (note the database password, the project ref, and the connection details under **Connect**).
2. Put the connection values in your shell (on the VPS or a Linux/Git-Bash prompt). Use the **Session pooler** values if the direct host does not connect:

   ```bash
   export PGHOST=<host> PGPORT=5432 PGUSER=postgres PGDATABASE=postgres PGSSLMODE=require
   export PGPASSWORD='<database password>'
   ```
3. Copy the dumps next to you and check them:

   ```bash
   cd /root/jsk-db-backups
   ls -la jsk-db-*.sql.gz jsk-auth-*.sql.gz        # pick the newest pair (same date)
   gzip -t jsk-db-2026-12-10_0330.sql.gz && gzip -t jsk-auth-2026-12-10_0330.sql.gz
   ```
4. Restore the **public schema first** (stop on the first error so nothing is half done):

   ```bash
   zcat jsk-db-2026-12-10_0330.sql.gz | psql -v ON_ERROR_STOP=1 --single-transaction
   ```
   If it complains that a table already exists, the project is not empty: use a fresh project.
   If it complains about the foreign key to `auth.users`, do step 5 first and then step 4 again (the accounts must exist before the profiles that point at them).
5. Restore the sign-in accounts:

   ```bash
   zcat jsk-auth-2026-12-10_0330.sql.gz | psql -v ON_ERROR_STOP=1
   ```
6. Re-create what a dump of `public` does not contain (triggers on `auth.users`, realtime list):
   * The sign-up and sign-in triggers live on `auth.users`. Run these two statements from the repo's migrations in the SQL editor (open the file, copy only the `CREATE TRIGGER ... ON auth.users ...` statement):
     * `drizzle/migrations/0000_rummy_accounts_wallets_rooms.sql`: the line containing `ON auth.users` for `handle_rummy_signup`
     * `drizzle/migrations/0012_login_history.sql`: `CREATE TRIGGER record_login ... ON auth.users`
   * Realtime: in the SQL editor run `ALTER PUBLICATION supabase_realtime ADD TABLE public.rooms, public.tp_tables, public.tp_seats;` and, if migration 0036 was applied, also `notifications, private_messages, club_messages, friendships, room_messages`.
7. Check the numbers:

   ```sql
   select (select count(*) from auth.users) as accounts, (select count(*) from public.profiles) as profiles, (select count(*) from public.wallets) as wallets, (select coalesce(sum(coins),0) from public.wallets) as coins;
   ```
   Compare with the live project (same query). They must match the day of the backup.
8. Point the app at the new project (only when you really switch): edit `/var/www/jsk-rummy/.env` on the VPS: `SUPABASE_URL`, `VITE_SUPABASE_URL`, the two publishable key names, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PROJECT_ID`, `DATABASE_HOST`, `DB_PASSWORD`. The `VITE_` values are baked into the web build, so the app must be **rebuilt and redeployed** (`deploy/vps-update.ps1`), not just restarted.
9. In the new project: Authentication → URL configuration → set the Site URL to `https://yeedigames.com` and re-add the redirect URLs and the Google sign-in settings if you use them.

Restoring one table or a few rows only: restore into a scratch project as above, then copy just those rows with `psql -c "\copy ..."` or the SQL editor. Do not restore over live tables.

## B. Rebuild the server (a new, empty VPS)

1. Create the VPS (Ubuntu 22.04 or 24.04), point the DNS `A` record of `yeedigames.com` (and `www`) to the new IP.
2. Basic packages (as root):

   ```bash
   apt-get update && apt-get install -y nginx certbot python3-certbot-nginx postgresql-client curl git
   curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs
   npm install -g pm2
   mkdir -p /var/www/jsk-rummy /root/jsk-config-backup
   ```
3. Get your saved settings back from your PC copy (see BACKUP.md step 4):

   ```powershell
   scp -r "D:\jsk-backups\jsk-config-backup\*" root@<NEW-VPS-IP>:/root/jsk-config-backup/
   ```
4. Put the files in place (on the VPS):

   ```bash
   cp /root/jsk-config-backup/nginx/yeedigames.com /etc/nginx/sites-available/yeedigames.com
   ln -sf /etc/nginx/sites-available/yeedigames.com /etc/nginx/sites-enabled/yeedigames.com
   mkdir -p /etc/nginx/snippets
   cp /root/jsk-config-backup/nginx/yeedigames-limits.conf /etc/nginx/conf.d/yeedigames-limits.conf
   cp /root/jsk-config-backup/nginx/yeedigames-security.conf /etc/nginx/snippets/yeedigames-security.conf
   cp /root/jsk-config-backup/ecosystem.config.cjs /var/www/jsk-rummy/ecosystem.config.cjs
   cp /root/jsk-config-backup/env.template /var/www/jsk-rummy/.env
   nano /var/www/jsk-rummy/.env        # fill in every value from your password manager; the names are already there
   chmod 600 /var/www/jsk-rummy/.env
   ```
   If the Nginx file still has the HTTPS lines of the old server, get a fresh certificate first: temporarily remove the `ssl` lines or run `certbot --nginx -d yeedigames.com -d www.yeedigames.com` after `nginx -t` passes on port 80.
5. Deploy the app from your PC (this builds and uploads the app; see `deploy/vps-update.ps1`; you type the password yourself):

   ```powershell
   cd D:\Downloads\jsk-royale-rummy-main\jsk-royale-rummy-main
   $env:VITE_TEEN_PATTI="on"; $env:VITE_AVIATOR="on"; $env:VITE_ROULETTE="on"
   .\deploy\vps-update.ps1
   ```
6. Start and keep it running after reboots (on the VPS):

   ```bash
   cd /var/www/jsk-rummy
   pm2 start ecosystem.config.cjs
   pm2 save && pm2 startup        # run the command it prints
   nginx -t && systemctl reload nginx
   ```
7. Put the backups back on the schedule: copy `deploy/backup/*.sh` to `/root/jsk-backup/` and add the cron lines from `BACKUP.md` step 2.5.
8. Check:

   ```bash
   curl -s https://yeedigames.com/api/health        # {"ok":true,"version":"..."}
   pm2 status                                      # jsk-rummy and jsk-worker both "online"
   ```
   Then sign in and open Admin → **Health**.
