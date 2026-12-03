# Backups (database + server settings)

Two layers. Do both. Nothing here is installed for you: you run the commands yourself.

* **Layer 1: Supabase's own backups** (managed by Supabase, restorable from the dashboard).
* **Layer 2: your own daily dump on the VPS** (`deploy/backup/db-backup.sh`, kept 14 days) plus a copy of the server settings.

> I could not check from here whether Supabase backups are switched on for your project: reading that needs a Supabase management token, which this project does not have. Look at step 1 yourself (30 seconds).

## 1. Check Supabase backups (read only)

1. Open https://supabase.com/dashboard and open your JSK project.
2. Left menu: **Database** → **Backups**. (Labels can differ a little between dashboard versions.)
3. Look at the two tabs:
   * **Scheduled backups**: if you see a list of daily backups with dates, daily backups are on. If it says backups are not available on your plan, you are on a plan without them (as far as I know the Free plan has no downloadable daily backups): then Layer 2 below is your only safety net, so set it up first.
   * **Point in time** (PITR): if it shows "Enable PITR" you do not have it. PITR is a paid add-on; it lets you go back to any second. It is optional for a small site; daily backups plus the nightly dump are usually enough.
4. Write down what you see (plan name, days kept, PITR on/off) in your own notes.
5. To turn things on: **Settings** (gear) → **Billing** → change the plan or add the PITR add-on. This costs money: decide yourself.

## 2. The nightly dump on the VPS

What it saves, every night at 03:30 Indian time, into `/root/jsk-db-backups`:

* `jsk-db-YYYY-MM-DD_HHMM.sql.gz` : the whole `public` schema (all tables, functions, data).
* `jsk-auth-YYYY-MM-DD_HHMM.sql.gz` : the sign-in accounts (`auth.users`, `auth.identities`), needed to restore players' logins.
* Files older than 14 days are deleted. A failed run deletes its partial files, writes `/root/jsk-db-backups/backup.log` and (if Telegram is set up, see `deploy/ALERTS.md`) sends you a message.

The files contain player data. They are readable by root only (mode 600). Never put them in the web folder or in Git.

### 2.1 Copy the scripts to the VPS (from your Windows PC, PowerShell)

Replace `<YOUR-VPS-IP>` with your server address.

```powershell
ssh root@<YOUR-VPS-IP> "mkdir -p /root/jsk-backup /root/jsk-db-backups"
scp "D:\Downloads\jsk-royale-rummy-main\jsk-royale-rummy-main\deploy\backup\db-backup.sh" root@<YOUR-VPS-IP>:/root/jsk-backup/db-backup.sh
scp "D:\Downloads\jsk-royale-rummy-main\jsk-royale-rummy-main\deploy\backup\config-backup.sh" root@<YOUR-VPS-IP>:/root/jsk-backup/config-backup.sh
```

### 2.2 On the VPS (ssh root@<YOUR-VPS-IP>)

```bash
sed -i 's/\r$//' /root/jsk-backup/db-backup.sh /root/jsk-backup/config-backup.sh
chmod 700 /root/jsk-backup/db-backup.sh /root/jsk-backup/config-backup.sh
apt-get update && apt-get install -y postgresql-client
pg_dump --version
```

`pg_dump` must be version **15 or newer** (Supabase uses Postgres 15 or 17). If it prints an older number:

```bash
apt-get install -y postgresql-common
/usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
apt-get install -y postgresql-client-17
```

### 2.3 Tell the script where the database is

The script reads `DATABASE_HOST` and `DB_PASSWORD` from `/var/www/jsk-rummy/.env` (the same names your local `.env.local` uses).

```bash
nano /var/www/jsk-rummy/.env
```

Make sure these lines exist (no quotes needed):

```
DATABASE_HOST=<host from Supabase>
DB_PASSWORD=<your database password>
DATABASE_USER=postgres
```

Where to find the values: Supabase dashboard → your project → **Connect** (or **Project Settings → Database → Connection string**).
* The **Direct connection** host (`db.<project-ref>.supabase.co`) only works if your VPS has IPv6. If the test below says "Network is unreachable", use the **Session pooler** instead: host like `aws-0-<region>.pooler.supabase.com`, and set `DATABASE_USER=postgres.<project-ref>` (the pooler needs the project ref in the user name), port 5432.
* The password is the database password you chose when the project was created (Project Settings → Database → **Reset database password** if you lost it; that changes the password everywhere it is used, so update `.env` after).

### 2.4 Test it (dry run first, then a real run)

```bash
DRY_RUN=1 /root/jsk-backup/db-backup.sh
/root/jsk-backup/db-backup.sh
ls -la /root/jsk-db-backups
gzip -t /root/jsk-db-backups/jsk-db-*.sql.gz && echo "file is a valid gzip"
zcat /root/jsk-db-backups/jsk-db-*.sql.gz | head -20
```

The dry run changes nothing and shows the file names and which old files would be deleted.

### 2.5 The daily schedule (03:30 Indian time)

First find the server's time zone:

```bash
timedatectl | grep "Time zone"
```

Open the schedule: `crontab -e` (choose nano if asked) and add the lines for YOUR case, then save.

If the server shows **UTC** (most common): 03:30 IST is 22:00 UTC the evening before:

```
0 22 * * * /root/jsk-backup/db-backup.sh >> /root/jsk-db-backups/cron.log 2>&1
15 22 * * 0 /root/jsk-backup/config-backup.sh >> /root/jsk-db-backups/cron.log 2>&1
```

If the server shows **Asia/Kolkata**:

```
30 3 * * * /root/jsk-backup/db-backup.sh >> /root/jsk-db-backups/cron.log 2>&1
45 3 * * 0 /root/jsk-backup/config-backup.sh >> /root/jsk-db-backups/cron.log 2>&1
```

(The second line saves the server settings every Sunday.) Check: `crontab -l`. Next morning: `ls -la /root/jsk-db-backups` and `tail /root/jsk-db-backups/backup.log`.

## 3. Server settings backup

`/root/jsk-backup/config-backup.sh` copies, into `/root/jsk-config-backup`:

* the Nginx site file and the two JSK Nginx include files,
* `ecosystem.config.cjs` (the pm2 setup),
* `env.template`: every variable **name** from `.env`, with the values removed.

Run once by hand: `DRY_RUN=1 /root/jsk-backup/config-backup.sh` then `/root/jsk-backup/config-backup.sh`.
The real values of `.env` are NOT in this backup on purpose. Keep them in a password manager (a note called "JSK .env").

## 4. Copy the backups OFF the server (important)

A backup on the same server dies with the server. Once a week, from your Windows PC:

```powershell
mkdir "D:\jsk-backups" -Force
scp -r root@<YOUR-VPS-IP>:/root/jsk-db-backups "D:\jsk-backups\"
scp -r root@<YOUR-VPS-IP>:/root/jsk-config-backup "D:\jsk-backups\"
```

Keep that folder private (it contains player data).

## 5. How you know it works

* `/root/jsk-db-backups` gets two new files every day; `backup.log` says `ok`.
* You get a Telegram message if a run fails (if Telegram is set up).
* Every few months do a **test restore** into a scratch Supabase project (see `deploy/RESTORE.md`). A backup that was never restored is only a hope.
