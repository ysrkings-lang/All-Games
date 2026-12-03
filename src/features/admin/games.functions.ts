import { createHash } from 'node:crypto';
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { TABLE_LEVELS } from '@/game/coin-policy';
import { MODES } from '@/game/match';
import { DROP_COINS } from '@/game/coin-policy';
import { RUMMY_COIN_STAKES } from '@/game/social-policy';
import { deriveWinningNumberFromSeeds } from '@/features/roulette/roulette-engine';
import { TIER_NAMES } from '@/features/teenpatti/tiers';
import { adminDb, isMissingObject, requireAdmin, writeAudit } from './guard.server';

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const reason = z.string().trim().min(5).max(200);

// ---------------- Rummy: the rules the games run on (read only) + the live rooms. Closing a room uses the existing audited action. ----------------
export const adminRummyInfo = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const rooms = await a.from('rooms').select('id,code,kind,mode,capacity,status,match_coins,turn_seconds,created_at,last_active_at').in('status', ['waiting', 'playing']).order('created_at', { ascending: false }).limit(100);
  const ids = (rooms.data ?? []).map((r: any) => r.id);
  const seats = ids.length ? await a.from('room_players').select('room_id').in('room_id', ids) : { data: [] };
  const count: Record<string, number> = {}; for (const s of seats.data ?? []) count[s.room_id] = (count[s.room_id] ?? 0) + 1;
  return {
    levels: [...TABLE_LEVELS], speeds: [30, 60], modes: MODES.map((m) => m), stakes: RUMMY_COIN_STAKES, dropCoins: DROP_COINS,
    rooms: (rooms.data ?? []).map((r: any) => ({ ...r, players: count[r.id] ?? 0 })),
  };
});

// ---------------- Teen Patti: the six tiers (editable) + live tables + close a table (bets refunded) ----------------
export const adminTpTiers = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const [tiers, live] = await Promise.all([
    a.from('tp_tables').select('id,name,status,boot_amount,min_entry_chips,chaal_limit,pot_limit,max_players,turn_seconds').eq('is_private', false).in('name', TIER_NAMES).order('min_entry_chips'),
    a.from('tp_tables').select('id,name,mode_id,status,is_private,boot_amount,current_round_id').in('status', ['playing', 'showdown']).limit(100),
  ]);
  const ids = (live.data ?? []).map((t: any) => t.id);
  const seats = ids.length ? await a.from('tp_seats').select('table_id,user_id,is_bot').in('table_id', ids) : { data: [] };
  const people: Record<string, number> = {}, bots: Record<string, number> = {};
  for (const s of seats.data ?? []) { if (s.user_id) people[s.table_id] = (people[s.table_id] ?? 0) + 1; else bots[s.table_id] = (bots[s.table_id] ?? 0) + 1; }
  return { tiers: tiers.data ?? [], live: (live.data ?? []).map((t: any) => ({ ...t, people: people[t.id] ?? 0, bots: bots[t.id] ?? 0 })) };
});
const tierInput = z.object({ id: z.string().uuid(), boot: z.number().int().min(1).max(100000), entry: z.number().int().min(2).max(10000000), chaal: z.number().int().min(1).max(100000000), pot: z.number().int().min(1).max(1000000000) })
  .refine((t) => t.entry >= t.boot * 2, 'The entry must be at least 2 x the boot.').refine((t) => t.chaal >= t.boot, 'The chaal limit must be at least the boot.').refine((t) => t.pot >= t.chaal, 'The pot limit must be at least the chaal limit.');
export const adminTpTierUpdate = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => tierInput.parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const before = await a.from('tp_tables').select('id,name,boot_amount,min_entry_chips,chaal_limit,pot_limit').eq('id', data.id).eq('is_private', false).in('name', TIER_NAMES).maybeSingle();
  if (!before.data) throw new Error('That tier table was not found.');
  const patch = { boot_amount: data.boot, min_entry_chips: data.entry, chaal_limit: data.chaal, pot_limit: data.pot, updated_at: new Date().toISOString() };
  const r = await a.from('tp_tables').update(patch).eq('id', data.id);
  if (r.error) throw new Error(r.error.message);
  await writeAudit(a, context.userId, 'tp_tier_update', { target: data.id, before: before.data, after: { name: before.data.name, ...patch } });
  return { ok: true };
});
const closeInput = z.object({ id: z.string().uuid(), reason });
export const adminTpTableClose = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => closeInput.parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const t = await a.from('tp_tables').select('id,name,status,current_round_id').eq('id', data.id).maybeSingle();
  if (!t.data) throw new Error('Table not found.'); if (t.data.status === 'closed') throw new Error('This table is already closed.');
  // Every person's bets in the unfinished round go back to their wallet (once each: the reference is unique), then the round is cancelled and the table closed.
  const refunds: { user: string; coins: number }[] = [];
  if (t.data.current_round_id) {
    const round = await a.from('tp_rounds').select('id,status').eq('id', t.data.current_round_id).maybeSingle();
    if (round.data && (round.data.status === 'playing' || round.data.status === 'showdown')) {
      const seats = await a.from('tp_seats').select('id,user_id,total_bet').eq('table_id', data.id).not('user_id', 'is', null);
      for (const s of seats.data ?? []) {
        const coins = Number(s.total_bet ?? 0); if (coins <= 0) continue;
        const mv = await a.rpc('game_coin_move', { uid: s.user_id, delta: coins, ref: `tp-close:${round.data.id}:${s.user_id}`, game: 'teenpatti', reason: 'Teen Patti table closed by admin: bets refunded' });
        if (mv.error) throw new Error(`Could not refund a player: ${mv.error.message}`);
        refunds.push({ user: s.user_id, coins });
      }
      await a.from('tp_rounds').update({ status: 'cancelled' }).eq('id', round.data.id);
    }
  }
  const r = await a.from('tp_tables').update({ status: 'closed', updated_at: new Date().toISOString() }).eq('id', data.id);
  if (r.error) throw new Error(r.error.message);
  await writeAudit(a, context.userId, 'tp_table_close', { target: data.id, before: { name: t.data.name, status: t.data.status }, after: { status: 'closed', refunds }, reason: data.reason });
  return { refunded: refunds.length };
});

// ---------------- Aviator: limits, bots, pause (migration 0035 for pause) + the last 50 rounds with a seed check ----------------
const cfg = (rows: any[]) => Object.fromEntries(rows.map((r) => [r.key, r.value]));
export const adminAvGet = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const [config, rounds] = await Promise.all([
    a.from('av_config').select('key,value'),
    a.from('av_rounds').select('id,status,crash_point,server_seed_hash,client_seed,server_seed,crashed_at,created_at').order('id', { ascending: false }).limit(50),
  ]);
  const c = cfg(config.data ?? []);
  const out = await Promise.all((rounds.data ?? []).map(async (r: any) => {
    if (r.status !== 'crashed' || !r.server_seed) return { ...r, server_seed: null, check: 'pending' };
    const calc = await a.rpc('av_compute_crash_point', { p_server_seed: r.server_seed, p_client_seed: r.client_seed ?? '', p_nonce: r.id });
    const hashOk = !r.server_seed_hash || sha256(r.server_seed) === r.server_seed_hash;
    const ok = !calc.error && Number(calc.data) === Number(r.crash_point) && hashOk;
    return { ...r, check: ok ? 'ok' : 'mismatch' };
  }));
  return { config: { min_bet: Number(c['min_bet'] ?? 1), max_bet: Number(c['max_bet'] ?? 10000), bots: c['demo_bots_enabled'] !== false && c['demo_bots_enabled'] !== 'false', paused: c['paused'] === true || c['paused'] === 'true' }, rounds: out };
});
const avInput = z.object({ min_bet: z.number().int().min(1).max(1000), max_bet: z.number().int().min(1).max(1000000), bots: z.boolean(), paused: z.boolean() }).refine((v) => v.max_bet >= v.min_bet, 'The maximum bet must be at least the minimum bet.');
export const adminAvSet = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => avInput.parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const cur = await a.from('av_config').select('key,value'); const c = cfg(cur.data ?? []);
  const before = { min_bet: Number(c['min_bet'] ?? 1), max_bet: Number(c['max_bet'] ?? 10000), bots: c['demo_bots_enabled'] !== false && c['demo_bots_enabled'] !== 'false', paused: c['paused'] === true || c['paused'] === 'true' };
  const rows = [{ key: 'min_bet', value: data.min_bet }, { key: 'max_bet', value: data.max_bet }, { key: 'demo_bots_enabled', value: data.bots }, { key: 'paused', value: data.paused }];
  const r = await a.from('av_config').upsert(rows, { onConflict: 'key' });
  if (r.error) throw new Error(r.error.message);
  await writeAudit(a, context.userId, 'aviator_config', { target: 'av_config', before, after: data });
  return { ok: true, pauseNeedsMigration: data.paused };
});

// ---------------- Roulette: limits, pause, chip values + the last 50 rounds with a seed check ----------------
const DEFAULT_CHIPS = [1, 5, 10, 25, 50, 100];
export const adminRlGet = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const [config, rounds, chips] = await Promise.all([
    a.from('rl_config').select('table_name,min_bet,max_bet,is_active,betting_duration_sec,spin_duration_sec').eq('id', 1).maybeSingle(),
    a.from('rl_rounds').select('id,round_number,status,winning_number,winning_color,server_seed_hash,server_seed,client_seed,nonce,rng_version,total_wagered,total_payout,created_at').order('round_number', { ascending: false }).limit(50),
    a.from('site_settings').select('value').eq('key', 'roulette_chips').maybeSingle(),
  ]);
  const out = await Promise.all((rounds.data ?? []).map(async (r: any) => {
    if (!r.server_seed) return { ...r, check: 'pending' };
    try { const n = await deriveWinningNumberFromSeeds(r.server_seed, r.client_seed, Number(r.nonce), r.rng_version ?? 2); return { ...r, check: n === r.winning_number && sha256(r.server_seed) === r.server_seed_hash ? 'ok' : 'mismatch' }; } catch { return { ...r, check: 'mismatch' }; }
  }));
  return { config: config.data, chips: Array.isArray(chips.data?.value) ? chips.data.value : DEFAULT_CHIPS, chipsNeedMigration: !!chips.error && isMissingObject(chips.error), rounds: out };
});
const rlInput = z.object({ min_bet: z.number().int().min(1).max(100), max_bet: z.number().int().min(10).max(5000), is_active: z.boolean(), chips: z.array(z.number().int().min(1).max(1000)).min(3).max(8) })
  .refine((v) => v.max_bet >= v.min_bet, 'The maximum bet must be at least the minimum bet.').refine((v) => v.chips.every((c, i, arr) => i === 0 || c > arr[i - 1]!), 'Chip values must go up (for example 1, 5, 10, 25).');
export const adminRlSet = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => rlInput.parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const [cur, chipsCur] = await Promise.all([a.from('rl_config').select('min_bet,max_bet,is_active').eq('id', 1).maybeSingle(), a.from('site_settings').select('value').eq('key', 'roulette_chips').maybeSingle()]);
  const upd = await a.from('rl_config').update({ min_bet: data.min_bet, max_bet: data.max_bet, is_active: data.is_active, updated_at: new Date().toISOString() }).eq('id', 1);
  if (upd.error) throw new Error(upd.error.message);
  const ch = await a.from('site_settings').upsert({ key: 'roulette_chips', value: data.chips, updated_by: context.userId, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  const chipsSaved = !ch.error;
  await writeAudit(a, context.userId, 'roulette_config', { target: 'rl_config', before: { ...cur.data, chips: Array.isArray(chipsCur.data?.value) ? chipsCur.data.value : DEFAULT_CHIPS }, after: { min_bet: data.min_bet, max_bet: data.max_bet, is_active: data.is_active, chips: chipsSaved ? data.chips : 'not saved (needs migration 0035)' } });
  return { ok: true, chipsSaved };
});
