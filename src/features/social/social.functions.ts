import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { enforceRateLimit } from '@/server/rate-limit';
import { LIMITS, ACTIVITIES, AVATARS } from './policy';
import { blockedBoth, cards, fail, friendIdsOf, presenceOf, sdb, NEEDS } from './social.server';

const uid = z.object({ userId: z.string().uuid() });

// ---------------- Stage 1: presence (the last_seen_at fallback; the live channel "online" runs in the browser) ----------------
export const presencePing = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ activity: z.enum(ACTIVITIES as [string, ...string[]]).nullable() }).parse(v))
  .handler(async ({ context, data }) => {
    enforceRateLimit('presence', context.userId, 6, 60_000);
    const db = await sdb();
    const r = await db.from('player_presence').upsert({ user_id: context.userId, last_seen_at: new Date().toISOString(), activity: data.activity }, { onConflict: 'user_id' });
    return { ok: !r.error }; // a missing table (0036 not applied) is not an error for the page
  });

// ---------------- Stage 2: friends ----------------
/** My friends (online, "in game"), requests in and out, and the players I blocked. */
export const friendsOverview = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  const db = await sdb(); const me = context.userId;
  const f = await db.from('friendships').select('id,requester,addressee,status,created_at').or(`requester.eq.${me},addressee.eq.${me}`).order('created_at', { ascending: false }).limit(500);
  if (f.error) return { needsMigration: true, friends: [], incoming: [], outgoing: [], blocked: [], me: { avatar: 'a1' } };
  const rows = f.data ?? [];
  const b = await db.from('player_blocks').select('blocked,created_at').eq('blocker', me);
  const blockedIds: string[] = (b.data ?? []).map((x: any) => x.blocked);
  const other = (r: any) => (r.requester === me ? r.addressee : r.requester);
  const card = await cards(db, [...rows.map(other), ...blockedIds, me]);
  const friendRows = rows.filter((r: any) => r.status === 'accepted');
  const pres = await presenceOf(db, friendRows.map(other));
  const friends = friendRows.map((r: any) => ({ ...card.get(other(r)), ...(pres.get(other(r)) ?? { online: false, activity: null }) })).filter((x: any) => x.id)
    .sort((a: any, z: any) => Number(z.online) - Number(a.online) || String(a.name).localeCompare(String(z.name)));
  const pending = rows.filter((r: any) => r.status === 'pending');
  return {
    needsMigration: false, friends,
    incoming: pending.filter((r: any) => r.addressee === me).map((r: any) => ({ requestId: r.id, at: r.created_at, ...card.get(r.requester) })),
    outgoing: pending.filter((r: any) => r.requester === me).map((r: any) => ({ requestId: r.id, at: r.created_at, ...card.get(r.addressee) })),
    blocked: blockedIds.map((id) => card.get(id)).filter(Boolean),
    me: { ...card.get(me) }, limits: { friends: LIMITS.friends, pendingSent: LIMITS.pendingSent },
  };
});

/** Search by customer ID (YG123456) or display name. Never shows myself, blocked players (either way) or anyone's e-mail. */
export const socialSearch = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ term: z.string().trim().min(2).max(40) }).parse(v))
  .handler(async ({ context, data }): Promise<any> => {
    enforceRateLimit('social-search', context.userId, 20, 60_000);
    const db = await sdb(); const me = context.userId;
    const term = data.term.replace(/[,()*%\\"]/g, ' ').trim();
    if (term.length < 2) return [];
    const isId = /^yg\d{3,6}$/i.test(term);
    const q = isId ? db.from('profiles').select('id').eq('customer_id', term.toUpperCase()).limit(5)
      : db.from('profiles').select('id').ilike('display_name', `%${term}%`).neq('id', me).limit(30);
    const r = await q; if (r.error) return [];
    const blocked = await blockedBoth(db, me);
    const ids = (r.data ?? []).map((x: any) => x.id).filter((id: string) => id !== me && !blocked.has(id)).slice(0, 20);
    const card = await cards(db, ids);
    const rel = await db.from('friendships').select('id,requester,addressee,status').or(`requester.eq.${me},addressee.eq.${me}`);
    const state = new Map<string, string>();
    for (const x of rel.error ? [] : rel.data ?? []) state.set(x.requester === me ? x.addressee : x.requester, x.status === 'accepted' ? 'friend' : x.requester === me ? 'sent' : 'received');
    return ids.map((id: string) => ({ ...card.get(id), relation: state.get(id) ?? 'none' })).filter((x: any) => x.id);
  });

export const friendRequest = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => uid.parse(v)).handler(async ({ context, data }) => {
  enforceRateLimit('friend-request', context.userId, 10, 60_000);
  const r = await (await sdb()).rpc('social_friend_request', { me: context.userId, other: data.userId });
  if (r.error) fail(r.error, 'Could not send the request.');
  return { result: r.data as 'sent' | 'accepted' };
});
export const friendRespond = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ requestId: z.string().uuid(), accept: z.boolean() }).parse(v)).handler(async ({ context, data }) => {
    enforceRateLimit('friend-respond', context.userId, 30, 60_000);
    const r = await (await sdb()).rpc('social_friend_respond', { me: context.userId, fid: data.requestId, accept: data.accept });
    if (r.error) fail(r.error, 'Could not answer the request.');
    return true;
  });
/** Remove a friend, or cancel a request I sent. */
export const friendRemove = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => uid.parse(v)).handler(async ({ context, data }) => {
  enforceRateLimit('friend-remove', context.userId, 20, 60_000);
  const r = await (await sdb()).rpc('social_friend_remove', { me: context.userId, other: data.userId });
  if (r.error) fail(r.error, 'Could not remove.');
  return true;
});
export const blockPlayer = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => uid.parse(v)).handler(async ({ context, data }) => {
  enforceRateLimit('block', context.userId, 20, 60_000);
  const r = await (await sdb()).rpc('social_block', { me: context.userId, other: data.userId });
  if (r.error) fail(r.error, 'Could not block.');
  return true;
});
export const unblockPlayer = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => uid.parse(v)).handler(async ({ context, data }) => {
  enforceRateLimit('block', context.userId, 20, 60_000);
  const r = await (await sdb()).rpc('social_unblock', { me: context.userId, other: data.userId });
  if (r.error) fail(r.error, 'Could not unblock.');
  return true;
});
/** Ids hidden from me (I blocked them or they blocked me): the chat uses it to hide lines. */
export const myBlockedIds = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => [...(await blockedBoth(await sdb(), context.userId))]);

/** Report a player: goes into the SAME admin inbox as the other player reports (player_reports). */
export const reportPlayer = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ userId: z.string().uuid(), reason: z.string().trim().min(5).max(500) }).parse(v)).handler(async ({ context, data }) => {
    enforceRateLimit('player-report', context.userId, 3, 60_000);
    const db = await sdb();
    if (data.userId === context.userId) throw new Error('You cannot report yourself.');
    const c = (await cards(db, [data.userId])).get(data.userId); if (!c) throw new Error('Player not found.');
    const r = await db.from('player_reports').insert({ user_id: context.userId, kind: 'complaint', body: `Player report · ${c.name} (${c.customerId}) · ${data.reason}`.slice(0, 2000) });
    if (r.error) throw new Error('Could not send the report.');
    return true;
  });

/** Players I shared a table with in the last 30 days (Rummy rooms and Teen Patti seats), newest first, never computers, never blocked. */
export const recentPlayers = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any[]> => {
  const db = await sdb(); const me = context.userId; const since = new Date(Date.now() - LIMITS.recentDays * 86_400_000).toISOString();
  const seen = new Map<string, number>();
  const mine = await db.from('room_players').select('room_id').eq('user_id', me).limit(300);
  const roomIds: string[] = (mine.data ?? []).map((x: any) => x.room_id);
  if (roomIds.length) {
    const rooms = await db.from('rooms').select('id,created_at').in('id', roomIds).gte('created_at', since);
    const when = new Map<string, number>((rooms.data ?? []).map((x: any) => [x.id, Date.parse(x.created_at)]));
    const others = await db.from('room_players').select('room_id,user_id').in('room_id', [...when.keys()]).neq('user_id', me).limit(2000);
    for (const o of others.data ?? []) seen.set(o.user_id, Math.max(seen.get(o.user_id) ?? 0, when.get(o.room_id) ?? 0));
  }
  const tpMine = await db.from('tp_seats').select('table_id').eq('user_id', me).limit(200);
  const tableIds: string[] = (tpMine.error ? [] : tpMine.data ?? []).map((x: any) => x.table_id);
  if (tableIds.length) {
    const tp = await db.from('tp_seats').select('user_id,joined_at').in('table_id', tableIds).eq('is_bot', false).neq('user_id', me).gte('joined_at', since).limit(1000);
    for (const o of tp.error ? [] : tp.data ?? []) if (o.user_id) seen.set(o.user_id, Math.max(seen.get(o.user_id) ?? 0, Date.parse(o.joined_at)));
  }
  const blocked = await blockedBoth(db, me); const friends = new Set(await friendIdsOf(db, me));
  const ids = [...seen.entries()].filter(([id]) => !blocked.has(id) && !friends.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([id]) => id);
  const card = await cards(db, ids);
  return ids.map((id) => ({ ...card.get(id), lastPlayed: new Date(seen.get(id)!).toISOString() })).filter((x) => x.id);
});

export const setMyAvatar = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ avatar: z.enum(AVATARS as [string, ...string[]]) }).parse(v)).handler(async ({ context, data }) => {
    enforceRateLimit('avatar', context.userId, 10, 60_000);
    const r = await (await sdb()).from('player_avatar').upsert({ user_id: context.userId, avatar: data.avatar }, { onConflict: 'user_id' });
    if (r.error) fail(r.error, 'Could not save.');
    return true;
  });
/** The pictures players chose, for the seats of one table: { playerId: "a1".."a12" }. Only players who chose one are listed. */
export const tableAvatars = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ ids: z.array(z.string().uuid()).max(8) }).parse(v)).handler(async ({ context, data }) => {
    enforceRateLimit('table-avatars', context.userId, 30, 60_000);
    const out: Record<string, string> = {};
    if (!data.ids.length) return out;
    const r = await (await sdb()).from('player_avatar').select('user_id,avatar').in('user_id', data.ids);
    if (!r.error) for (const x of r.data ?? []) if (AVATARS.includes(x.avatar)) out[x.user_id] = x.avatar;
    return out;   // a missing table (migration 0036 not applied) just means nobody chose one: everyone keeps the illustrated picture
  });
export { NEEDS };
