import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { adminDb, requireAdmin, writeAudit } from './guard.server';

/** Only these accounts (by Player ID) may add coins to the house reserve. Every other admin can look at the reserve and the reports, nothing more. */
export const HOUSE_OWNER_CUSTOMER_IDS = ['YG100003'];
async function isHouseOwner(a: any, userId: string): Promise<boolean> {
  const r = await a.from('profiles').select('customer_id').eq('id', userId).maybeSingle();
  return !r.error && !!r.data?.customer_id && HOUSE_OWNER_CUSTOMER_IDS.includes(r.data.customer_id);
}

export type SettlementRow = { txId: string; gameId: string; userId: string; name: string; customerId: string | null; result: 'WIN' | 'LOSS'; amount: number; at: string };
export type RummySettlementsView = {
  ready: boolean; reserve: number; canTopUp: boolean;
  totals: { wins: number; losses: number; winCount: number; lossCount: number; houseNet: number; fees: number };
  held: { gameId: string; needed: number; since: string }[];
  rows: SettlementRow[];
};

/** Admin > Wallet: the reserve, the totals and the last 100 Rummy settlements (migration 0044). `ready` is false until the migration is applied. */
export const adminRummySettlements = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<RummySettlementsView> => {
  await requireAdmin(context);
  const a = await adminDb();
  const canTopUp = await isHouseOwner(a, context.userId);
  const empty: RummySettlementsView = { ready: false, reserve: 0, canTopUp, totals: { wins: 0, losses: 0, winCount: 0, lossCount: 0, houseNet: 0, fees: 0 }, held: [], rows: [] };
  const [w, tot, held, rs] = await Promise.all([
    a.from('house_wallet').select('coins').eq('id', 1).maybeSingle(),
    a.rpc('rummy_settlement_totals'),
    a.from('rummy_held').select('room_id,needed,created_at').order('created_at', { ascending: true }).limit(50),
    a.from('rummy_settlements').select('id,room_id,user_id,result,amount,created_at').neq('result', 'HOUSE').order('created_at', { ascending: false }).limit(100),
  ]);
  if (tot.error || rs.error) return { ...empty, reserve: Number(w.data?.coins ?? 0) };
  const ids = [...new Set((rs.data ?? []).map((r: { user_id: string }) => r.user_id))];
  let prof = ids.length ? await a.from('profiles').select('id,display_name,customer_id').in('id', ids) : { data: [], error: null };
  if (prof.error) prof = await a.from('profiles').select('id,display_name').in('id', ids) as typeof prof;
  const pm = new Map<string, { display_name?: string; customer_id?: string | null }>(((prof.data ?? []) as { id: string; display_name: string; customer_id?: string | null }[]).map((p) => [p.id, p]));
  const t = (tot.data ?? {}) as Record<string, number>;
  return {
    ready: true, reserve: Number(w.data?.coins ?? 0), canTopUp,
    totals: { wins: Number(t['wins'] ?? 0), losses: Number(t['losses'] ?? 0), winCount: Number(t['winCount'] ?? 0), lossCount: Number(t['lossCount'] ?? 0), houseNet: Number(t['houseNet'] ?? 0), fees: Number(t['fees'] ?? 0) },
    held: (held.data ?? []).map((h: { room_id: string; needed: number; created_at: string }) => ({ gameId: h.room_id, needed: Number(h.needed), since: h.created_at })),
    rows: (rs.data ?? []).map((r: { id: string; room_id: string; user_id: string; result: 'WIN' | 'LOSS'; amount: number; created_at: string }) => ({
      txId: r.id, gameId: r.room_id, userId: r.user_id, name: pm.get(r.user_id)?.display_name ?? 'Player', customerId: pm.get(r.user_id)?.customer_id ?? null, result: r.result, amount: Number(r.amount), at: r.created_at,
    })),
  };
});

/** Admin adds coins to the house reserve; matches parked because the reserve was short are settled right away. Audited. */
export const adminHouseTopUp = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ amount: z.number().int().min(1).max(10_000_000), note: z.string().trim().min(5).max(120) }).parse(v))
  .handler(async ({ context, data }): Promise<{ balance: number; settledHeld: number }> => {
    await requireAdmin(context);
    const a = await adminDb();
    if (!(await isHouseOwner(a, context.userId))) throw new Error('Only the owner can add coins to the reserve.');
    const r = await a.rpc('house_reserve_topup', { p_amount: data.amount, p_note: data.note });
    if (r.error) throw new Error(r.error.message);
    const out = r.data as { balance: number; settledHeld: number };
    await writeAudit(a, context.userId, 'house_topup', { amount: data.amount, note: data.note, balance: out.balance, settledHeld: out.settledHeld });
    return { balance: Number(out.balance), settledHeld: Number(out.settledHeld) };
  });
