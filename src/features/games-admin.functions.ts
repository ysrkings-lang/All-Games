import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

// Admin tools for the three free-play games (Teen Patti, Aviator, Roulette). Every call checks the admin role first,
// then works through the server-side client; nothing here changes the database structure.
// Teen Patti chip changes are written to the ledger with the admin's id.
type Ctx = { supabase: any; userId: string };
async function requireAdmin(context: any) {
  const role = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (role.error || !role.data) throw new Error('Admin access required.');
}
async function db(): Promise<any> { return (await import('@/integrations/supabase/client.server')).supabaseAdmin as any; }

export const adminGamesOverview = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await requireAdmin(context);
  const a = await db();
  const [tpPlayers, tpTables, avProfiles, avWallets, avRounds, avConfig, rlWallets, rlStats, rlRounds, rlConfig, profiles, wallets] = await Promise.all([
    a.from('tp_players').select('id,username,display_name,chips,games_played,games_won,status').order('created_at', { ascending: false }).limit(200),
    a.from('tp_tables').select('id,name,status,is_private,boot_amount,max_players').neq('status', 'closed').limit(40),
    a.from('av_profiles').select('id,display_name,status,currency').order('created_at', { ascending: false }).limit(200),
    a.from('av_wallets').select('user_id,balance').limit(500),
    a.from('av_rounds').select('id,status,crash_point,created_at').order('id', { ascending: false }).limit(20),
    a.from('av_config').select('key,value'),
    a.from('rl_wallets').select('user_id,available_coins,total_wagered,total_won').order('updated_at', { ascending: false }).limit(200),
    a.from('rl_stats').select('user_id,rounds_played').limit(500),
    a.from('rl_rounds').select('id,round_number,winning_number,winning_color,created_at').order('round_number', { ascending: false }).limit(20),
    a.from('rl_config').select('table_name,is_active,min_bet,max_bet,betting_duration_sec,spin_duration_sec').eq('id', 1).maybeSingle(),
    a.from('profiles').select('id,display_name').limit(1000),
    a.from('wallets').select('user_id,coins,locked_paid_coins').limit(5000),
  ]);
  const name = new Map<string, string>(((profiles.data ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]));
  // ONE wallet (migration 0032): every game's balance is wallets.coins. The old per-game balance columns are history only.
  const walletRows = (wallets.data ?? []) as { user_id: string; coins: number; locked_paid_coins: number }[];
  const bal = new Map<string, number>(walletRows.map((w) => [w.user_id, Number(w.coins)]));
  void avWallets;
  const played = new Map<string, number>(((rlStats.data ?? []) as { user_id: string; rounds_played: number }[]).map((s) => [s.user_id, Number(s.rounds_played)]));
  return {
    tp: { players: ((tpPlayers.data ?? []) as { id: string }[]).map((p) => ({ ...p, chips: bal.get(p.id) ?? 0 })), tables: tpTables.data ?? [] },
    locked: walletRows.filter((w) => Number(w.locked_paid_coins) > 0).map((w) => ({ user_id: w.user_id, name: name.get(w.user_id) ?? 'Player', coins: Number(w.coins), locked: Number(w.locked_paid_coins) })),
    av: {
      players: ((avProfiles.data ?? []) as { id: string; display_name: string; status: string; currency: string }[]).map((p) => ({ ...p, balance: bal.get(p.id) ?? 0 })),
      rounds: avRounds.data ?? [],
      config: Object.fromEntries(((avConfig.data ?? []) as { key: string; value: unknown }[]).map((c) => [c.key, c.value as string | number | boolean | null])) as Record<string, string | number | boolean | null>,
    },
    rl: {
      players: ((rlWallets.data ?? []) as { user_id: string; available_coins: number; total_wagered: number; total_won: number }[]).map((w) => ({ ...w, available_coins: bal.get(w.user_id) ?? 0, name: name.get(w.user_id) ?? 'Player', rounds: played.get(w.user_id) ?? 0 })),
      rounds: rlRounds.data ?? [],
      config: rlConfig.data ?? null,
    },
  };
});

export const adminTpAdjustChips = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ userId: z.string().uuid(), amount: z.number().int().refine((n) => n !== 0 && Math.abs(n) <= 1_000_000, 'Amount must be 1 to 1,000,000 coins.'), reason: z.string().trim().min(5).max(200) }).parse(v))
  .handler(async ({ context, data }) => {
    await requireAdmin(context);
    const a = await db();
    const exists = await a.from('tp_players').select('id').eq('id', data.userId).maybeSingle();
    if (!exists.data) throw new Error('That player has not opened Teen Patti yet.');
    // One wallet: the balance change is game_coin_move (locked row, never below 0, once per reference).
    const mv = await a.rpc('game_coin_move', { uid: data.userId, delta: data.amount, ref: `admin:${crypto.randomUUID()}`, game: 'admin', reason: data.amount > 0 ? 'Admin credit' : 'Admin debit' });
    if (mv.error) throw new Error(mv.error.message);
    if (!mv.data?.ok) throw new Error(mv.data?.reason === 'insufficient' ? 'The player does not have that many coins.' : 'Could not change the balance.');
    const next = Number(mv.data.balance);
    await a.from('tp_wallet_transactions').insert({ user_id: data.userId, type: data.amount > 0 ? 'admin_credit' : 'admin_debit', amount: data.amount, balance_after: next, description: data.reason, created_by: (context as Ctx).userId });
    return { chips: next };
  });

const statusInput = z.object({ userId: z.string().uuid(), status: z.enum(['active', 'suspended']) });
export const adminTpSetStatus = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => statusInput.parse(v)).handler(async ({ context, data }) => {
  await requireAdmin(context);
  const r = await (await db()).from('tp_players').update({ status: data.status }).eq('id', data.userId);
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});
export const adminAvSetStatus = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => statusInput.parse(v)).handler(async ({ context, data }) => {
  await requireAdmin(context);
  const r = await (await db()).from('av_profiles').update({ status: data.status }).eq('id', data.userId);
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});
export const adminRlSetActive = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ active: z.boolean() }).parse(v)).handler(async ({ context, data }) => {
  await requireAdmin(context);
  const r = await (await db()).from('rl_config').update({ is_active: data.active }).eq('id', 1);
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});

// Paid coins that are locked (bought, not usable in any game): an admin releases them into the balance or marks them refunded (paid back by hand).
// Every call writes an admin_audit row inside the database function.
export const adminReleaseLockedCoins = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ userId: z.string().uuid(), amount: z.number().int().min(1).max(1_000_000), mode: z.enum(['release', 'refund']), note: z.string().trim().min(5).max(200) }).parse(v))
  .handler(async ({ context, data }) => {
    await requireAdmin(context);
    const r = await (await db()).rpc('release_locked_paid_coins', { actor: (context as Ctx).userId, uid: data.userId, amount: data.amount, mode: data.mode, note: data.note });
    if (r.error) throw new Error(r.error.message);
    return r.data as { locked_left: number; balance: number };
  });

// The read-only snapshot of every player's balances in all four games, taken when the games moved to one wallet (migration 0032).
export const adminWalletSnapshot = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  await requireAdmin(context);
  const a = await db();
  const [snap, profiles] = await Promise.all([
    a.from('wallet_reset_0032').select('user_id,old_coins,old_teenpatti,old_aviator,old_roulette,locked_paid_coins,new_coins,reset_at').order('old_coins', { ascending: false }).limit(1000),
    a.from('profiles').select('id,display_name').limit(2000),
  ]);
  if (snap.error) throw new Error(snap.error.message);
  const name = new Map<string, string>(((profiles.data ?? []) as { id: string; display_name: string }[]).map((p) => [p.id, p.display_name]));
  return { rows: ((snap.data ?? []) as { user_id: string; old_coins: number; old_teenpatti: number | null; old_aviator: number | null; old_roulette: number | null; locked_paid_coins: number; new_coins: number; reset_at: string }[]).map((r) => ({ ...r, name: name.get(r.user_id) ?? 'Player' })) };
});
