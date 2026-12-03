import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { HOUSE_FEE_PERCENT } from '@/game/coin-policy';
import { adminDb, cleanTerm, requireAdmin, writeAudit } from './guard.server';

/** Wallet: find a player by name, customer ID or player id (20 results). */
export const adminWalletSearch = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ q: z.string().trim().min(2).max(80) }).parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb(); const term = cleanTerm(data.q); const isUuid = z.string().uuid().safeParse(term).success;
  let r = await a.from('profiles').select('id,display_name,customer_id').or([`display_name.ilike.*${term}*`, `customer_id.ilike.*${term}*`, ...(isUuid ? [`id.eq.${term}`] : [])].join(',')).limit(20);
  if (r.error) r = await a.from('profiles').select('id,display_name').ilike('display_name', `%${term}%`).limit(20);
  const ids = (r.data ?? []).map((p: any) => p.id);
  const w = ids.length ? await a.from('wallets').select('user_id,coins,locked_paid_coins').in('user_id', ids) : { data: [] };
  const wm = Object.fromEntries((w.data ?? []).map((x: any) => [x.user_id, x]));
  return (r.data ?? []).map((p: any) => ({ id: p.id, name: p.display_name, customerId: p.customer_id ?? null, coins: wm[p.id]?.coins ?? 0, locked: wm[p.id]?.locked_paid_coins ?? 0 }));
});

/** One wallet: balance, locked paid coins, the last 100 ledger rows and the reset snapshot (when it exists). */
export const adminWalletDetail = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const [p, w, l, s] = await Promise.all([
    a.from('profiles').select('id,display_name').eq('id', data.id).maybeSingle(), a.from('wallets').select('coins,locked_paid_coins').eq('user_id', data.id).maybeSingle(),
    a.from('coin_ledger').select('id,amount,reason,reference,created_at').eq('user_id', data.id).order('created_at', { ascending: false }).limit(100),
    a.from('wallet_reset_0032').select('old_coins,old_teenpatti,old_aviator,old_roulette,locked_paid_coins,new_coins,reset_at').eq('user_id', data.id).maybeSingle(),
  ]);
  if (!p.data) throw new Error('Player not found.');
  return { id: data.id, name: p.data.display_name, coins: w.data?.coins ?? 0, locked: w.data?.locked_paid_coins ?? 0, ledger: l.data ?? [], snapshot: s.error ? null : (s.data ?? null) };
});

const adjustInput = z.object({ userId: z.string().uuid(), amount: z.number().int().refine((n) => n !== 0 && Math.abs(n) <= 1_000_000, 'The amount must be between 1 and 1,000,000 (use a minus sign to take coins).'), reason: z.string().trim().min(5).max(200) });
/**
 * Admin adjust (+ add / - take). It goes through game_coin_move: the wallet row is locked, the balance never goes below 0, and the reference is unique, so one click is
 * one change. The audit row records who, the player, the balance before and after, and the reason.
 */
export const adminWalletAdjust = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => adjustInput.parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const before = await a.from('wallets').select('coins').eq('user_id', data.userId).maybeSingle();
  if (!before.data) throw new Error('That player has no wallet.');
  const mv = await a.rpc('game_coin_move', { uid: data.userId, delta: data.amount, ref: `admin:${crypto.randomUUID()}`, game: 'admin', reason: `Admin ${data.amount > 0 ? 'credit' : 'debit'}: ${data.reason}`.slice(0, 120) });
  if (mv.error) throw new Error(mv.error.message);
  if (!mv.data?.ok) throw new Error(mv.data?.reason === 'insufficient' ? `The player only has ${before.data.coins} coins: the balance can never go below 0.` : 'Could not change the balance.');
  await writeAudit(a, context.userId, 'wallet_adjust', { target: data.userId, before: { coins: before.data.coins }, after: { coins: mv.data.balance }, amount: data.amount, reason: data.reason });
  return { balance: Number(mv.data.balance) };
});

/** The house account: the platform fee collected from Rummy matches (migration 0038). Read only. `ready` is false until the migration is applied. */
export const adminHouseWallet = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<{ ready: boolean; coins: number; last24h: number; percent: number; recent: { amount: number; game: string; created_at: string }[] }> => {
  await requireAdmin(context);
  const a = await adminDb();
  const day = new Date(Date.now() - 86_400_000).toISOString();
  const [w, recent, today] = await Promise.all([
    a.from('house_wallet').select('coins').eq('id', 1).maybeSingle(),
    a.from('house_ledger').select('amount,game,created_at').order('created_at', { ascending: false }).limit(20),
    a.from('house_ledger').select('amount').gte('created_at', day).limit(5000),
  ]);
  if (w.error) return { ready: false, coins: 0, last24h: 0, percent: HOUSE_FEE_PERCENT, recent: [] };
  return { ready: true, coins: Number(w.data?.coins ?? 0), last24h: (today.data ?? []).reduce((n: number, r: { amount: number }) => n + Number(r.amount), 0), percent: HOUSE_FEE_PERCENT, recent: (recent.data ?? []) as { amount: number; game: string; created_at: string }[] };
});
