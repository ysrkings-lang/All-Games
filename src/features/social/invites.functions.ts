import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { enforceRateLimit } from '@/server/rate-limit';
import { cards, fail, sdb } from './social.server';

// ---------------- Stage 3: notifications and invitations ----------------
export const notificationsList = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  const db = await sdb();
  const r = await db.from('notifications').select('id,kind,title,body,data,read_at,created_at').eq('user_id', context.userId).order('created_at', { ascending: false }).limit(30);
  if (r.error) return { items: [], unread: 0, needsMigration: true };
  const items = (r.data ?? []) as any[];
  // an invitation that ran out of time is shown as expired
  const ids = items.filter((n) => n.kind === 'game_invite' && n.data?.invite).map((n) => n.data.invite);
  const inv = ids.length ? await db.from('game_invites').select('id,status,expires_at').in('id', ids) : { data: [] };
  const state = new Map<string, string>(((inv.data ?? []) as any[]).map((i) => [i.id, i.status === 'pending' && Date.parse(i.expires_at) <= Date.now() ? 'expired' : i.status]));
  const unread = await db.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', context.userId).is('read_at', null);
  return { items: items.map((n) => ({ ...n, inviteState: n.data?.invite ? state.get(n.data.invite) ?? 'expired' : null })), unread: unread.count ?? 0, needsMigration: false };
});
export const notificationsRead = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ ids: z.array(z.string().uuid()).max(50).optional() }).parse(v)).handler(async ({ context, data }) => {
    enforceRateLimit('notif-read', context.userId, 30, 60_000);
    const db = await sdb(); let q = db.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', context.userId).is('read_at', null);
    if (data.ids?.length) q = q.in('id', data.ids);
    const r = await q; if (r.error) fail(r.error);
    return true;
  });

/** Invite a friend to the Rummy friends room or the Teen Patti private table I am sitting at. */
export const inviteFriend = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ friendId: z.string().uuid(), game: z.enum(['rummy', 'teenpatti']), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,12}$/) }).parse(v))
  .handler(async ({ context, data }) => {
    enforceRateLimit('invite', context.userId, 10, 60_000);
    const db = await sdb(); const me = context.userId;
    // only a real table I am at: a made-up code cannot be sent to anybody
    if (data.game === 'rummy') {
      const room = await db.from('rooms').select('id,status,kind').eq('code', data.code).in('status', ['waiting', 'playing']).maybeSingle();
      const mem = room.data ? await db.from('room_players').select('user_id').eq('room_id', room.data.id).eq('user_id', me).maybeSingle() : { data: null };
      if (!room.data || room.data.kind !== 'friends' || !mem.data) throw new Error('Open your friends room first, then invite.');
    } else {
      const t = await db.from('tp_tables').select('id,is_private,status').eq('room_code', data.code).neq('status', 'closed').maybeSingle();
      const seat = t.data ? await db.from('tp_seats').select('id').eq('table_id', t.data.id).eq('user_id', me).maybeSingle() : { data: null };
      if (!t.data?.is_private || !seat.data) throw new Error('Open your private table first, then invite.');
    }
    const r = await db.rpc('social_invite_create', { me, other: data.friendId, g: data.game, c: data.code });
    if (r.error) fail(r.error, 'Could not send the invitation.');
    return { id: r.data as string };
  });
/** Accept (returns what to join, valid for 10 minutes) or decline an invitation sent to me. */
export const respondInvite = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ id: z.string().uuid(), accept: z.boolean() }).parse(v)).handler(async ({ context, data }): Promise<{ game: 'rummy' | 'teenpatti'; code: string } | null> => {
    enforceRateLimit('invite-respond', context.userId, 20, 60_000);
    const db = await sdb();
    if (!data.accept) { const d = await db.rpc('social_invite_decline', { me: context.userId, iid: data.id }); if (d.error) fail(d.error); return null; }
    const r = await db.rpc('social_invite_accept', { me: context.userId, iid: data.id });
    if (r.error) fail(r.error, 'Could not accept the invitation.');
    return r.data as { game: 'rummy' | 'teenpatti'; code: string };
  });
/** My friends I can invite (names only) for the invite picker. */
export const invitableFriends = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any[]> => {
  const db = await sdb(); const me = context.userId;
  const f = await db.from('friendships').select('requester,addressee').eq('status', 'accepted').or(`requester.eq.${me},addressee.eq.${me}`);
  if (f.error) return [];
  const ids = (f.data ?? []).map((x: any) => (x.requester === me ? x.addressee : x.requester));
  const c = await cards(db, ids);
  return ids.map((id: string) => c.get(id)).filter(Boolean);
});
