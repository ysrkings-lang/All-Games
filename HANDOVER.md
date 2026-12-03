# JSK Gaming: handover document

Date: 1 Dec 2026. Status: everything below is built and tested **locally**. Nothing from phases 2, 4 and 5 is deployed to the live site. No migration was applied by the assistant.

## 1. What the project is

- JSK Gaming platform: Rummy, Teen Patti, Aviator, Roulette, one coin wallet, deposits and withdrawals, tournaments.
- Stack: TanStack Start (React 19, Vite, Nitro) with the user's own Supabase. Live site https://yeedigames.com runs on the user's VPS: pm2 app `jsk-rummy` (port 3100) behind Nginx. Folder on the VPS: `/var/www/jsk-rummy`.
- Local folder: `D:\Downloads\jsk-royale-rummy-main\jsk-royale-rummy-main`. Dev server: port 8080 (`npm run dev`).
- The project is also connected to Lovable: never rewrite pushed git history; do not hand-edit `supabase/migrations` or generated files.

## 2. Standing rules (from the owner)

- Never print secrets, emails, full IPs or bank details.
- Migrations are numbered files in `drizzle/migrations`. The owner applies them by hand in the Supabase SQL editor. Never apply one yourself.
- Deploy **only** when the owner says "deploy" (`deploy/vps-update.ps1`, the owner types the password; build with `VITE_TEEN_PATTI=on VITE_AVIATOR=on VITE_ROULETTE=on`).
- Flags in `src/game/social-policy.ts` stay as they are: `DEPOSITS_ENABLED=true`, `WITHDRAWALS_ENABLED=true`, `RUMMY_COIN_STAKES=true`, `DAILY_REWARD_ENABLED=false`, `TOPUP_ENABLED=false`.
- Every admin server function checks the admin role on the server and every admin write goes into `admin_audit`. No player is ever auto-banned: fraud only flags.
- After each stage: `npx tsc --noEmit`, `npx vitest run`, and a production build (`NITRO_PRESET=node-server npx vite build`, plus `npm run build:worker`).

## 3. Migrations: what is applied

| File | Status |
|---|---|
| 0000 to 0034 | Applied (0031 not confirmed). |
| 0035_admin.sql | Applied (the support ticket test ran). Settings, announcements, support tickets, worker heartbeat, Aviator pause. |
| 0036_social.sql | **NOT applied.** Friends, blocks, presence, invites, notifications, private chat, chat filter, clubs. 13 tables, all with row level security. |
| 0037_analytics.sql | **NOT applied.** Events, sessions, device hashes, presence samples, daily stats, errors, worker runs, fraud flags, game event triggers, worker functions. |

All new pages tolerate a missing migration (they show "not open yet" or empty data).

## 4. What was built (by phase)

**Phase 2: Administration** (`/admin`): Overview, Players (list, profile, suspend with reason), Games (Rummy, Teen Patti tiers, Aviator, Roulette), Wallet (atomic adjust, never below 0), Deposits, Cashouts, Tournaments, Support inbox, Audit log, Settings (maintenance mode with admin bypass, game on/off, banners, announcements, FAQ, Terms, Privacy). Old tabs live at `/admin/legacy`. Player side: `/help`, `/faq`, `/terms`, `/privacy`.
Key files: `src/features/admin/*`, `src/components/admin/*`, `src/components/site/SiteGate.tsx`.

**Phase 4: Social**: `/social` (friends, requests, find, recent, blocked), invites from a Rummy friends room or a Teen Patti private table, notifications bell, private chat, realtime table chat, `/clubs` and `/clubs/$id`, Admin > Social (bad-word list).
Key files: `src/features/social/*`, `src/components/social/*`.

**Phase 5: Analytics, monitoring, fraud, backups**: `/admin/analytics`, `/admin/health`, `/admin/errors`, `/admin/fraud`, public `/api/health`, Telegram alerts from the worker, five fraud rules, backup scripts.
Key files: `src/features/analytics/*`, `src/features/monitor/*`, `src/features/fraud/*`, `src/server/alerts.ts`, `src/server/telegram.ts`, `src/server/worker.ts`, `deploy/backup/*`.

## 5. Things the owner must do (nothing is done for them)

1. Apply `0036_social.sql`, then `0037_analytics.sql` in the Supabase SQL editor (once each).
2. Realtime: after 0036, check Database > Publications > `supabase_realtime` lists the five tables; in Realtime settings make sure Realtime is on and "Allow public access" is on (the presence channel `online` is public). Without Realtime the pages still work by polling.
3. Telegram alerts (optional): follow `deploy/ALERTS.md`.
4. Backups: follow `deploy/BACKUP.md` (copy scripts, install `postgresql-client`, add `DATABASE_HOST` and `DB_PASSWORD` to the VPS `.env`, add the cron line: `0 22 * * *` if the VPS is on UTC, `30 3 * * *` if on Asia/Kolkata). Copy backups to the PC weekly. Check **Database > Backups** in Supabase (the assistant could not read it).
5. Deploy when ready. After deploying, **start or restart `jsk-worker`** (it was not running on the VPS at last check; it runs the new analytics, health, alert and fraud jobs). Apply the Nginx changes in `deploy/jsk-rummy/NGINX-APPLY.md` if not yet done.
6. After each migration is applied, run the skipped tests (section 7).

## 6. How to run things

```powershell
npm run dev                                   # dev server on 8080 (also regenerates src/routeTree.gen.ts)
npx tsc --noEmit
npx vitest run
npx playwright test e2e/admin-shell.spec.ts   # needs .env.local (real Supabase, temp users, cleaned up afterwards)
npm run build:worker                          # builds .output/worker.mjs
```

- Only ONE dev server should run: two of them corrupt `src/routeTree.gen.ts` (delete the file and restart if that happens).
- Two route files with the same name after dots/dashes collide in the route tree (that is why the admin pages are `deposits` and `cashouts`, not `payments` and `withdrawals`).
- Playwright and vitest tests use temporary `e2e_` users. Users who finished a match cannot be deleted (protected history); 15 old ones remain. The owner was offered safe SQL to clear them.

## 7. Tests and their state

- `tsc` clean. Vitest: 509 passing, 2 skipped. Production build and worker build succeed.
- Skipped until the migrations are applied: `e2e/social-db.spec.ts` (6 database tests: row level security, block both ways, request accepted once, invite expiry, club roles, club competition), the full flow in `e2e/social.spec.ts` (friend request, accept, online, invite, same room, club chat).
- Backup scripts were tested as dry runs only (no Postgres on the PC). A real dump and a test restore into a scratch Supabase project still have to be done once on the VPS.
- Known flaky test: one existing unit test failed in 2 of 7 full runs and passed on rerun (likely timing under load). Not tracked down.

## 8. Known limits and open decisions

- Fast-move fraud rule covers Rummy only (not Teen Patti). Win-rate rule counts games against computers too.
- Function response times (p50/p95) live in process memory and reset on restart.
- Analytics read at most about 60,000 rows per query and say so on the page when cut short.
- Club competitions show in the public tournament list; only club members can register.
- Teen Patti pays human winners the whole pot including computers' staked chips (differs from the Rummy rule that computers neither pay nor win). The owner has not decided.
- Legal flag raised earlier: real-money rummy can be restricted in some Indian states. Owner's responsibility.

## 9. Where to read more

- `deploy/BACKUP.md`, `deploy/RESTORE.md`, `deploy/ALERTS.md`, `deploy/jsk-rummy/NGINX-APPLY.md`.
- Migration headers (each file explains what it changes and how to roll back).
- `AGENTS.md` (project rules) and `src/game/social-policy.ts`, `src/game/coin-policy.ts` (flags and coin numbers).
- Local-only file `manual-test-logins.local.txt` (test passwords; delete when done; never share).
