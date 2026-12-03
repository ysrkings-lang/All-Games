// Server only. Session and login tracking, written so that ONE action writes ONE event (a repeated call changes nothing).
export type EventName = 'login' | 'game_start' | 'game_end' | 'session_start' | 'session_end' | 'error' | 'fast_move';
export type GameName = 'rummy' | 'teenpatti' | 'aviator' | 'roulette';
export interface EventRow { user_id: string | null; event: EventName; game?: GameName | null; meta?: Record<string, unknown>; created_at?: string }
/** What the tracker needs from the database (a thin adapter in `supabaseStore`, a fake in the tests). */
export interface SessionStore {
  insertSession(row: { id: string; user_id: string; ip_hash: string; device_hash: string; started_at: string }): Promise<boolean>; // false = this session id already exists
  insertEvent(row: EventRow): Promise<void>;
  upsertDevice(userId: string, ipHash: string, deviceHash: string, now: string): Promise<void>;
  latestLogin(userId: string): Promise<{ at: string; method: string } | null>; // login_history
  latestLoginEvent(userId: string): Promise<string | null>;                    // the newest 'login' event time
}
/** First call of a browser session: session_start once, the device row, and a 'login' event if a new sign-in happened since the last one. */
export async function startSession(store: SessionStore, a: { userId: string; sessionId: string; ipHash: string; deviceHash: string; now?: Date }): Promise<{ created: boolean }> {
  const now = (a.now ?? new Date()).toISOString();
  const created = await store.insertSession({ id: a.sessionId, user_id: a.userId, ip_hash: a.ipHash, device_hash: a.deviceHash, started_at: now });
  if (!created) return { created: false };
  await store.insertEvent({ user_id: a.userId, event: 'session_start', meta: { session: a.sessionId }, created_at: now });
  await store.upsertDevice(a.userId, a.ipHash, a.deviceHash, now);
  const login = await store.latestLogin(a.userId);
  if (login) {
    const seen = await store.latestLoginEvent(a.userId);
    if (!seen || Date.parse(login.at) > Date.parse(seen)) await store.insertEvent({ user_id: a.userId, event: 'login', meta: { method: login.method }, created_at: login.at });
  }
  return { created: true };
}

export function supabaseStore(db: any): SessionStore {
  return {
    async insertSession(row) { const r = await db.from('app_sessions').upsert(row, { onConflict: 'id', ignoreDuplicates: true }).select('id'); if (r.error) throw new Error(r.error.message); return (r.data ?? []).length > 0; },
    async insertEvent(row) { const r = await db.from('app_events').insert(row); if (r.error) throw new Error(r.error.message); },
    async upsertDevice(userId, ipHash, deviceHash, now) {
      const cur = await db.from('login_devices').select('seen_count').eq('user_id', userId).eq('ip_hash', ipHash).eq('device_hash', deviceHash).maybeSingle();
      if (cur.data) await db.from('login_devices').update({ last_seen: now, seen_count: cur.data.seen_count + 1 }).eq('user_id', userId).eq('ip_hash', ipHash).eq('device_hash', deviceHash);
      else await db.from('login_devices').insert({ user_id: userId, ip_hash: ipHash, device_hash: deviceHash, first_seen: now, last_seen: now });
    },
    async latestLogin(userId) { const r = await db.from('login_history').select('signed_in_at,method').eq('user_id', userId).order('signed_in_at', { ascending: false }).limit(1); return r.error || !r.data?.[0] ? null : { at: r.data[0].signed_in_at, method: r.data[0].method }; },
    async latestLoginEvent(userId) { const r = await db.from('app_events').select('created_at').eq('user_id', userId).eq('event', 'login').order('created_at', { ascending: false }).limit(1); return r.error ? null : r.data?.[0]?.created_at ?? null; },
  };
}
/** One event; a missing table (0037 not applied) or any error is swallowed, because tracking must never break the app. */
export async function recordEvent(db: any, row: EventRow): Promise<void> {
  try { await db.from('app_events').insert(row); } catch { /* ignore */ }
}
