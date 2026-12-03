// JSK background worker (Node). Keeps timed things moving when nobody has a page open:
//   Rummy turn deadlines / computer moves (2 s), tournaments (10 s), Aviator rounds (1 s), Roulette settlement (2 s).
// Every task is idempotent (versioned commits, unique references, database locks), so it is safe next to the page-driven advances.
// TODO (needs a migration): a database advisory lock so two workers never run the same task at once. Run ONE worker (pm2 app "jsk-worker").
// Run:   node --env-file=.env .output/worker.mjs        (built by: npm run build:worker)
import type { SupabaseClient } from '@supabase/supabase-js';
import { coinOutcome } from '@/features/coin-outcome.server';
import { tournamentOnMatchFinished, tournamentTick } from '@/features/tournaments.server';
import type { Match } from '@/game/match';
import { advanceRummyRooms } from './rummy-advance';
import { realRummyDeps } from './rummy-deps';
import { TP_WORKER_HEADER, workerToken } from '@/features/teenpatti/timeouts.server';
import { createScheduler, isRecent, type Task } from './scheduler';
import { evaluateAlerts, createRunTracker, newAlertState } from './alerts';
import { sendTelegram } from './telegram';

// What the worker saw (for /admin/health and for the Telegram alerts).
export const tracker = createRunTracker();
let siteFailStreak = 0; let alertState = newAlertState();
const HEALTH_URL = () => process.env['HEALTH_URL'] || 'http://127.0.0.1:3100/api/health';

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
const admin = async () => (await import('@/integrations/supabase/client.server')).supabaseAdmin as unknown as SupabaseClient;

export { realRummyDeps };

/** A real person's bet in the last 5 minutes, or a person's bet that is still live. */
export async function aviatorHasActivity(now: number = Date.now()): Promise<boolean> {
  const c = await admin();
  const newest = await c.from('av_bets').select('created_at').eq('is_bot', false).order('created_at', { ascending: false }).limit(1);
  if (newest.error) throw new Error(`av_bets: ${newest.error.message}`);
  if (isRecent((newest.data?.[0] as { created_at?: string } | undefined)?.created_at, now)) return true;
  const live = await c.from('av_bets').select('id').eq('is_bot', false).eq('status', 'active').limit(1);
  if (live.error) throw new Error(`av_bets: ${live.error.message}`);
  return (live.data?.length ?? 0) > 0;
}

/** Asks the web app (same machine, port 3100 on the server; APP_URL for tests) to run the Teen Patti turn timers. The token is made from the private service key. */
export async function tpTimeouts(fetchFn: typeof fetch = fetch): Promise<void> {
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY']; if (!key) return;
  const base = (process.env['APP_URL'] || 'http://127.0.0.1:3100').replace(/\/+$/, '');
  const r = await fetchFn(`${base}/api/tp-timeouts`, { method: 'POST', headers: { [TP_WORKER_HEADER]: workerToken(key) }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`tp-timeouts: HTTP ${r.status}`);
}

export function buildTasks(enabled: Set<string>): Task[] {
  enabled = new Set([...enabled, 'heartbeat', 'sessions', 'presence_sample', 'rollup', 'monitor', 'healthcheck', 'fraud', 'tp_timeouts']);
  const rpc = async (fn: string, args: Record<string, unknown> = {}) => {
    const r = await (await admin()).rpc(fn, args);
    if (r.error) throw new Error(`${fn}: ${r.error.message}`);
  };
  // For jobs that need a newer migration: a missing function is "nothing to do yet", not a failure (so it does not raise an alert).
  const rpcOptional = async (fn: string, args: Record<string, unknown> = {}) => {
    const r = await (await admin()).rpc(fn, args);
    if (r.error && !/could not find the function|does not exist|schema cache/i.test(r.error.message)) throw new Error(`${fn}: ${r.error.message}`);
  };
  const all: Task[] = [
    // One row every 15 s so the admin Overview can show "last worker activity" (needs migration 0035; quiet until then).
    { name: 'heartbeat', everyMs: 15_000, onErrorDelayMs: 300_000, run: async () => { const r = await (await admin()).from('worker_heartbeat').upsert({ id: 1, at: new Date().toISOString(), info: { tasks: [...enabled] } }); if (r.error) throw new Error(`worker_heartbeat: ${r.error.message}`); } },
    // Analytics (migration 0037; quiet until it is applied): close quiet sessions, sample who is online (once a minute), roll old events up (every 6 hours).
    { name: 'sessions', everyMs: 60_000, onErrorDelayMs: 300_000, run: () => rpcOptional('analytics_close_sessions') },
    { name: 'presence_sample', everyMs: 60_000, onErrorDelayMs: 300_000, run: () => rpcOptional('analytics_sample_presence') },
    { name: 'rollup', everyMs: 6 * 3_600_000, onErrorDelayMs: 3_600_000, run: () => rpcOptional('analytics_rollup', { p_days: 180 }) },
    // Monitoring: check the site's public health address every minute; every 30 s save what the tasks did and send Telegram alerts (optional, from .env).
    { name: 'healthcheck', everyMs: 60_000, run: async () => {
      try { const r = await fetch(HEALTH_URL(), { signal: AbortSignal.timeout(8000) }); siteFailStreak = r.ok ? 0 : siteFailStreak + 1; } catch { siteFailStreak++; }
    } },
    { name: 'monitor', everyMs: 30_000, onErrorDelayMs: 300_000, run: async () => {
      const db = await admin(); const iso = (t: number | null) => (t ? new Date(t).toISOString() : null);
      const rows = tracker.rows().filter((r) => r.task !== 'monitor').map((r) => ({ task: r.task, last_run_at: iso(r.lastRunAt), last_ok_at: iso(r.lastOkAt), last_error: r.lastError, fail_streak: r.streak, runs: r.runs, fails: r.fails, updated_at: new Date().toISOString() }));
      if (rows.length) { const w = await db.from('worker_runs').upsert(rows, { onConflict: 'task' }); if (w.error && !/worker_runs|does not exist/i.test(w.error.message)) throw new Error(w.error.message); }
      const since = new Date(Date.now() - 10 * 60_000).toISOString();
      const e = await db.from('app_errors').select('id', { count: 'exact', head: true }).eq('severity', 'error').gte('created_at', since);
      const out = evaluateAlerts({ taskStreaks: tracker.streaks(), siteFailStreak, errorsLast10Min: e.error ? 0 : e.count ?? 0 }, alertState, Date.now());
      alertState = out.state;
      for (const m of out.messages) { log(`[worker] alert: ${m.slice(0, 80)}`); await sendTelegram(m); }
    } },
    // Fraud rules every 30 minutes. They only create flags for an admin (needs migration 0037; a missing table is not an error).
    { name: 'fraud', everyMs: 30 * 60_000, onErrorDelayMs: 10 * 60_000, run: async () => { const { runFraudScan } = await import('@/features/fraud/fraud.server'); const r = await runFraudScan(await admin()); if (r.saved) log(`[worker] fraud: ${r.saved} new flag(s)`); } },
    { name: 'rummy', everyMs: 2000, run: async () => { await advanceRummyRooms(realRummyDeps(), log); } },
    { name: 'tournaments', everyMs: 10_000, run: () => tournamentTick() },
    // Teen Patti turn timers (no browser needed): the app finds rounds whose timer ran out on a PERSON's turn and gives the offline one grace, then packs them.
    { name: 'tp_timeouts', everyMs: 3000, onErrorDelayMs: 60_000, run: () => tpTimeouts() },
    // These two need migration 0030 (service-role access); until it is applied they log once a minute at most.
    // Idle guard: tick only when a person bet in the last 5 minutes or still has a live bet (computer bettors do not count). Otherwise rounds
    // are not created all day for nobody; a person who just watches still advances the round through the page itself.
    { name: 'aviator', everyMs: 1000, onErrorDelayMs: 60_000, shouldRun: () => aviatorHasActivity(), run: () => rpc('av_engine_tick', { p_wait: false }) },
    { name: 'roulette', everyMs: 2000, onErrorDelayMs: 60_000, run: () => rpc('rl_settle_all_due') },
  ];
  return all.filter((t) => enabled.has(t.name));
}

async function main() {
  const enabled = new Set((process.env['WORKER_TASKS'] ?? 'rummy,tournaments,aviator,roulette').split(',').map((s) => s.trim()).filter(Boolean));
  const scheduler = createScheduler(buildTasks(enabled), log, Date.now, (name, ok, msg, at) => tracker.record(name, ok, msg, at));
  log(`[worker] started, tasks: ${[...enabled].join(', ')}`);
  let stopping = false;
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stopping = true; log(`[worker] ${sig}, stopping`); });
  process.on('unhandledRejection', (e) => log(`[worker] unhandled: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}`));
  const maxMs = Number(process.env['WORKER_MAX_SECONDS'] ?? 0) * 1000; // 0 = run forever (a time limit is for local proofs)
  const started = Date.now();
  while (!stopping && (!maxMs || Date.now() - started < maxMs)) {
    await scheduler.tick();
    await new Promise((r) => setTimeout(r, 500));
  }
  log('[worker] stopped');
}
if (!process.env['VITEST']) void main();
