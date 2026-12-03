import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { adminDb, isMissingObject, requireAdmin } from '@/features/admin/guard.server';
import { DEPOSITS_ENABLED, WITHDRAWALS_ENABLED } from '@/game/social-policy';
import { computeCoins, computeOverview, computeRupees, resolveRange, dayKey, type EventLite, type Range } from './compute';

// Admin > Analytics. Three SEPARATE data sources: events (activity), the coin ledger (virtual coins) and payments / withdrawals (rupees).
const rangeInput = z.object({ preset: z.enum(['today', '7d', '30d', 'custom']), from: z.string().optional(), to: z.string().optional() });
const rangeOf = (d: z.infer<typeof rangeInput>): Range => resolveRange(d.preset, new Date(), d.preset === 'custom' ? { from: d.from ?? '', to: d.to ?? '' } : undefined);
const PAGE = 1000; const MAX_PAGES = 60;
/** Reads a table in pages of 1000 (the API limit), at most 60 pages; `capped` tells the page that the answer was cut. */
async function pages(make: (from: number, to: number) => any): Promise<{ rows: any[]; capped: boolean; error: any }> {
  const rows: any[] = [];
  for (let p = 0; p < MAX_PAGES; p++) {
    const r = await make(p * PAGE, p * PAGE + PAGE - 1);
    if (r.error) return { rows, capped: false, error: r.error };
    rows.push(...(r.data ?? []));
    if ((r.data ?? []).length < PAGE) return { rows, capped: false, error: null };
  }
  return { rows, capped: true, error: null };
}

export const adminAnalytics = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => rangeInput.parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context); const db = await adminDb(); const r = rangeOf(data);
  const since = new Date(r.to.getTime() - 30 * 86_400_000).toISOString(); const from = new Date(Math.min(r.from.getTime(), Date.parse(since))).toISOString();
  const ev = await pages((a, b) => db.from('app_events').select('user_id,event,game,meta,created_at').in('event', ['login', 'session_start', 'session_end', 'game_start', 'game_end', 'error']).gte('created_at', from).lt('created_at', r.to.toISOString()).order('created_at').range(a, b));
  if (ev.error) return { needsMigration: isMissingObject(ev.error), error: isMissingObject(ev.error) ? null : 'Could not load the events.' };
  const regs = await pages((a, b) => db.from('profiles').select('id,created_at').order('created_at').range(a, b));
  const peaks = await db.rpc('analytics_presence_peaks', { p_from: r.from.toISOString(), p_to: r.to.toISOString() });
  const o = computeOverview(ev.rows as EventLite[], regs.rows, (peaks.error ? [] : peaks.data ?? []).map((p: any) => ({ day: dayKey(p.day), peak: p.peak })), r);
  return { needsMigration: false, overview: o, capped: ev.capped, range: { from: r.from.toISOString(), to: r.to.toISOString() } };
});

/** Virtual coins only (welcome, rewards, top-ups; won / lost per game). Reads the coin ledger and the Teen Patti chip log, never a payment table. */
export const adminAnalyticsCoins = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => rangeInput.parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context); const db = await adminDb(); const r = rangeOf(data);
  const led = await pages((a, b) => db.from('coin_ledger').select('amount,reason,reference,created_at').gte('created_at', r.from.toISOString()).lt('created_at', r.to.toISOString()).order('created_at').range(a, b));
  if (led.error) return { error: 'Could not load the coin ledger.' };
  const tp = await pages((a, b) => db.from('tp_wallet_transactions').select('type,amount,created_at').in('type', ['table_bet', 'table_win']).gte('created_at', r.from.toISOString()).lt('created_at', r.to.toISOString()).order('created_at').range(a, b));
  return { coins: computeCoins(led.rows, tp.error ? [] : tp.rows, r), capped: led.capped || tp.capped };
});

/** Rupee payments and withdrawals only, and only when the deposit switch is on. Never reads a coin table. */
export const adminAnalyticsPayments = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => rangeInput.parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  if (!DEPOSITS_ENABLED) return { disabled: true };
  const db = await adminDb(); const r = rangeOf(data);
  const pay = await pages((a, b) => db.from('payment_requests').select('status,amount_paise,created_at').gte('created_at', r.from.toISOString()).lt('created_at', r.to.toISOString()).order('created_at').range(a, b));
  if (pay.error) return { error: 'Could not load the payments.' };
  const wd = WITHDRAWALS_ENABLED ? await pages((a, b) => db.from('withdrawal_requests').select('status,amount_paise,created_at').gte('created_at', r.from.toISOString()).lt('created_at', r.to.toISOString()).order('created_at').range(a, b)) : { rows: [], capped: false, error: null };
  return { disabled: false, rupees: computeRupees(pay.rows, wd.error ? [] : wd.rows, r), withdrawalsOn: WITHDRAWALS_ENABLED, capped: pay.capped || wd.capped };
});
