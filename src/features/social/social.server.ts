// Server only. Shared helpers of the social server functions. Players are described by display name, customer ID and avatar ONLY (never e-mail).
import { isMissingObject } from '@/features/admin/guard.server';
import { ONLINE_MS, type Activity } from './policy';

export const NEEDS = 'Social features need migration 0036 (not applied yet).';
export async function sdb(): Promise<any> { return (await import('@/integrations/supabase/client.server')).supabaseAdmin as any; }
/** Throws the database message (our own RAISE texts are written for players) or a friendly "needs migration" text. */
export function fail(e: { code?: string; message?: string }, fallback = 'Something went wrong.'): never {
  if (isMissingObject(e)) throw new Error(NEEDS);
  const m = e.message ?? '';
  throw new Error(m && m.length < 140 && !/violates|constraint|syntax|permission denied/i.test(m) ? m : fallback);
}
export interface Card { id: string; name: string; customerId: string; avatar: string }
/** Display name, customer ID and avatar for these players. */
export async function cards(db: any, ids: string[]): Promise<Map<string, Card>> {
  const out = new Map<string, Card>(); const list = [...new Set(ids)].slice(0, 500);
  if (!list.length) return out;
  const p = await db.from('profiles').select('id,display_name,customer_id').in('id', list);
  const a = await db.from('player_avatar').select('user_id,avatar').in('user_id', list);
  const av = new Map<string, string>(((a.error ? [] : a.data) ?? []).map((r: any) => [r.user_id, r.avatar]));
  for (const r of p.data ?? []) out.set(r.id, { id: r.id, name: r.display_name, customerId: r.customer_id ?? '', avatar: av.get(r.id) ?? 'a1' });
  return out;
}
/** Everybody I blocked plus everybody who blocked me (both ways). */
export async function blockedBoth(db: any, me: string): Promise<Set<string>> {
  const r = await db.from('player_blocks').select('blocker,blocked').or(`blocker.eq.${me},blocked.eq.${me}`);
  const s = new Set<string>();
  if (!r.error) for (const x of r.data ?? []) s.add(x.blocker === me ? x.blocked : x.blocker);
  return s;
}
export async function friendIdsOf(db: any, me: string): Promise<string[]> {
  const r = await db.from('friendships').select('requester,addressee').eq('status', 'accepted').or(`requester.eq.${me},addressee.eq.${me}`);
  return r.error ? [] : (r.data ?? []).map((x: any) => (x.requester === me ? x.addressee : x.requester));
}
/** id -> { online, activity } from the last_seen_at fallback table. */
export async function presenceOf(db: any, ids: string[], now = Date.now()): Promise<Map<string, { online: boolean; activity: Activity | null }>> {
  const out = new Map<string, { online: boolean; activity: Activity | null }>();
  if (!ids.length) return out;
  const r = await db.from('player_presence').select('user_id,last_seen_at,activity').in('user_id', ids);
  for (const x of r.error ? [] : r.data ?? []) {
    const online = now - Date.parse(x.last_seen_at) < ONLINE_MS;
    out.set(x.user_id, { online, activity: online ? x.activity ?? null : null });
  }
  return out;
}
