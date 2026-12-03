import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { adminDb, requireAdmin, writeAudit } from './guard.server';

/** One tournament: registered people (with names), matches, the result and the placing list (winner first, then by how far each person got). Read only. */
export const adminTournamentDetail = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const [t, entries, matches] = await Promise.all([
    a.from('social_tournaments').select('*').eq('id', data.id).maybeSingle(),
    a.from('tournament_entries').select('id,user_id,alias,bot_name,seed,status').eq('tournament_id', data.id).order('seed'),
    a.from('tournament_matches').select('round,slot,room_id,player_a,player_b,winner_id,entries,winner_entry').eq('tournament_id', data.id).order('round').order('slot'),
  ]);
  if (!t.data) throw new Error('Tournament not found.');
  const ids = [...new Set<string>([...(entries.data ?? []).map((e: any) => e.user_id), t.data.winner_id].filter(Boolean))];
  const names = ids.length ? await a.from('profiles').select('id,display_name').in('id', ids) : { data: [] };
  const nm = Object.fromEntries((names.data ?? []).map((p: any) => [p.id, p.display_name]));
  const reached: Record<string, number> = {};
  for (const m of matches.data ?? []) for (const u of [m.player_a, m.player_b, ...(m.entries ?? [])]) if (u) reached[u] = Math.max(reached[u] ?? 0, m.round);
  const people = (entries.data ?? []).map((e: any) => ({ entryId: e.id, userId: e.user_id, name: e.user_id ? (nm[e.user_id] ?? e.alias ?? 'Player') : (e.bot_name ?? 'Computer'), computer: !e.user_id, status: e.status, seed: e.seed, round: reached[e.user_id ?? e.id] ?? 0 }));
  const placing = [...people].sort((x, y) => Number(y.userId === t.data.winner_id) - Number(x.userId === t.data.winner_id) || y.round - x.round).map((p, i) => ({ place: i + 1, ...p }));
  return { tournament: t.data, winnerName: t.data.winner_id ? (nm[t.data.winner_id] ?? t.data.winner_name ?? null) : (t.data.winner_name ?? null), people, matches: matches.data ?? [], placing };
});
const removeInput = z.object({ tournamentId: z.string().uuid(), entryId: z.string().uuid(), reason: z.string().trim().min(5).max(200) });
/** Removes a registered person before the start (migration 0035). Audited. */
export const adminTournamentRemoveEntry = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => removeInput.parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const e = await a.from('tournament_entries').select('id,user_id,alias,bot_name,status').eq('id', data.entryId).eq('tournament_id', data.tournamentId).maybeSingle();
  if (!e.data) throw new Error('That entry was not found.');
  const r = await a.rpc('tournament_admin_remove_entry', { tid: data.tournamentId, entry: data.entryId });
  if (r.error) throw new Error(r.error.code === 'PGRST202' || r.error.code === '42883' ? 'Removing people needs migration 0035 (not applied yet).' : r.error.message);
  await writeAudit(a, context.userId, 'tournament_remove_entry', { target: data.tournamentId, before: { entry: e.data.id, user: e.data.user_id, name: e.data.alias ?? e.data.bot_name, status: e.data.status }, after: { removed: true }, reason: data.reason });
  return { ok: true };
});
