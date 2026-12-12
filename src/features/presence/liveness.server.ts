// Server / worker only. Reads the heartbeats and writes the disconnect log (migration 0041). Every function fails OPEN: if the tables are missing
// (0041 not applied yet) nobody is "offline" and nothing is logged, so the games behave exactly as before.
import { isOffline, longOfflineSeatIds, offlineSeatIds, type DisconnectEvent, type DisconnectKind, type HeartbeatGame } from '@/game/liveness';

const db = async (): Promise<any> => (await import('@/integrations/supabase/client.server')).supabaseAdmin;

/** user id -> last heartbeat (ISO). People who never pinged, and a missing table, give no entry. */
export async function lastHeartbeats(userIds: string[], game: HeartbeatGame): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return out;
  try {
    const r = await (await db()).from('player_heartbeats').select('user_id,last_heartbeat').eq('game', game).in('user_id', ids);
    if (!r.error) for (const x of r.data ?? []) out.set(x.user_id, x.last_heartbeat);
  } catch { /* fail open */ }
  return out;
}
export async function userIsOffline(userId: string, game: HeartbeatGame, now = Date.now()): Promise<boolean> {
  return isOffline((await lastHeartbeats([userId], game)).get(userId) ?? null, now);
}

/** Rummy seat ids ("p0"...) of the people at this table whose browser has gone quiet. */
export async function rummyOfflineIds(roomId: string, now = Date.now()): Promise<Set<string>> {
  try {
    const p = await (await db()).from('room_players').select('user_id,seat').eq('room_id', roomId);
    if (p.error || !(p.data ?? []).length) return new Set();
    const hb = await lastHeartbeats((p.data as { user_id: string }[]).map((x) => x.user_id), 'rummy');
    return offlineSeatIds((p.data as { user_id: string; seat: number }[]).map((x) => ({ seat: x.seat, last_heartbeat: hb.get(x.user_id) ?? null })), now);
  } catch { return new Set(); }
}

/** Seat ids of the people at this table who have sent no heartbeat for 30 s (the 30-second auto-drop). A failing read means nobody. */
export async function rummyLongOfflineIds(roomId: string, now = Date.now()): Promise<Set<string>> {
  try {
    const p = await (await db()).from('room_players').select('user_id,seat').eq('room_id', roomId);
    if (p.error || !(p.data ?? []).length) return new Set();
    const hb = await lastHeartbeats((p.data as { user_id: string }[]).map((x) => x.user_id), 'rummy');
    return longOfflineSeatIds((p.data as { user_id: string; seat: number }[]).map((x) => ({ seat: x.seat, last_heartbeat: hb.get(x.user_id) ?? null })), now);
  } catch { return new Set(); }
}

export interface LogRow { user_id: string; game: HeartbeatGame; ref: string | null; kind: DisconnectKind; detail?: Record<string, unknown> }
export async function logDisconnects(rows: LogRow[]): Promise<void> {
  if (!rows.length) return;
  try { for (const r of rows) await (await db()).from('disconnect_events').insert({ ...r, detail: r.detail ?? {} }); } catch { /* the log never blocks a game */ }
}
/** Rummy: write what a timed advance did about offline people (seat id -> user). */
export async function recordRummyEvents(roomId: string, events: DisconnectEvent[]): Promise<void> {
  if (!events.length) return;
  try {
    const p = await (await db()).from('room_players').select('user_id,seat').eq('room_id', roomId);
    if (p.error) return;
    const byId = new Map((p.data as { user_id: string; seat: number }[]).map((x) => [`p${x.seat}`, x.user_id]));
    await logDisconnects(events.flatMap((e) => { const user_id = byId.get(e.playerId); return user_id ? [{ user_id, game: 'rummy' as const, ref: roomId, kind: e.kind }] : []; }));
  } catch { /* fail open */ }
}

/** Teen Patti: give this person their ONE grace of the round. True only the first time (a unique row per round and person, so it cannot be given twice). */
export async function tryGrantGrace(userId: string, game: HeartbeatGame, ref: string): Promise<boolean> {
  try {
    const r = await (await db()).from('disconnect_events').insert({ user_id: userId, game, ref, kind: 'grace', detail: {} });
    return !r.error; // a repeat hits the unique index; a missing table is also an error: then no grace, the old behaviour applies
  } catch { return false; }
}
export async function graceUsedFor(userId: string, game: HeartbeatGame, ref: string): Promise<boolean> {
  try {
    const r = await (await db()).from('disconnect_events').select('id').eq('user_id', userId).eq('game', game).eq('ref', ref).eq('kind', 'grace').limit(1);
    return !r.error && (r.data ?? []).length > 0;
  } catch { return false; }
}
