import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { enforceRateLimit } from '@/server/rate-limit';
import { CLUB_LOGOS, LIMITS, weekStartUtc, type ClubRole } from './policy';
import { filterChat } from './chat.server';
import { blockedBoth, cards, fail, presenceOf, sdb } from './social.server';

const id = z.object({ clubId: z.string().uuid() });
const logo = z.enum(CLUB_LOGOS);

// ---------------- Stage 5: JSK Clubs ----------------
/** Every club (public and invite-only), my club and the invitations waiting for me. */
export const clubsOverview = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  const db = await sdb(); const me = context.userId;
  const c = await db.from('clubs').select('id,name,logo,description,join_mode,max_members,owner_id,created_at').order('created_at', { ascending: false }).limit(200);
  if (c.error) return { needsMigration: true, clubs: [], mine: null, invites: [], leaderboard: [] };
  const members = await db.from('club_members').select('club_id,user_id,role');
  const count = new Map<string, number>(); let mine: { clubId: string; role: ClubRole } | null = null;
  for (const m of members.data ?? []) { count.set(m.club_id, (count.get(m.club_id) ?? 0) + 1); if (m.user_id === me) mine = { clubId: m.club_id, role: m.role }; }
  const inv = await db.from('club_requests').select('id,club_id,invited_by,created_at').eq('user_id', me).eq('kind', 'invite').eq('status', 'pending');
  const mineReq = await db.from('club_requests').select('club_id').eq('user_id', me).eq('kind', 'request').eq('status', 'pending');
  const board = await db.rpc('club_leaderboard_week');
  const byId = new Map<string, any>((c.data ?? []).map((x: any) => [x.id, x]));
  const clubs = (c.data ?? []).map((x: any) => ({ ...x, members: count.get(x.id) ?? 0 }));
  return {
    needsMigration: false, clubs, mine: mine ? { ...mine, club: clubs.find((x: any) => x.id === mine!.clubId) } : null,
    asked: (mineReq.data ?? []).map((r: any) => r.club_id),
    invites: (inv.data ?? []).map((r: any) => ({ requestId: r.id, club: byId.get(r.club_id) ? { ...byId.get(r.club_id), members: count.get(r.club_id) ?? 0 } : null })).filter((r: any) => r.club),
    leaderboard: (board.error ? [] : board.data ?? []).map((r: any, i: number) => ({ rank: i + 1, wins: r.wins, club: clubs.find((x: any) => x.id === r.club_id) })).filter((r: any) => r.club),
    weekStart: weekStartUtc().toISOString(),
  };
});

/** One club. Members see the member list, requests (staff), chat and competitions; everybody else sees the card only. */
export const clubDetail = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => id.parse(v)).handler(async ({ context, data }): Promise<any> => {
  enforceRateLimit('club-read', context.userId, 60, 60_000);
  const db = await sdb(); const me = context.userId;
  const c = await db.from('clubs').select('id,name,logo,description,join_mode,max_members,owner_id,created_at').eq('id', data.clubId).maybeSingle();
  if (c.error || !c.data) throw new Error('Club not found.');
  const mem = await db.from('club_members').select('user_id,role,joined_at').eq('club_id', data.clubId);
  const rows = mem.data ?? []; const mine = rows.find((m: any) => m.user_id === me)?.role as ClubRole | undefined;
  const base = { club: { ...c.data, members: rows.length }, myRole: mine ?? null };
  if (!mine) { const asked = await db.from('club_requests').select('id').eq('club_id', data.clubId).eq('user_id', me).eq('status', 'pending').maybeSingle(); return { ...base, asked: !!asked.data }; }
  const since = weekStartUtc().toISOString();
  const wins = await db.from('game_result_statements').select('user_id').in('user_id', rows.map((m: any) => m.user_id)).eq('result', 'Won').gte('completed_at', since);
  const w = new Map<string, number>(); for (const x of wins.data ?? []) w.set(x.user_id, (w.get(x.user_id) ?? 0) + 1);
  const card = await cards(db, rows.map((m: any) => m.user_id)); const pres = await presenceOf(db, rows.map((m: any) => m.user_id));
  const blocked = await blockedBoth(db, me);
  const members = rows.map((m: any) => ({ ...card.get(m.user_id), role: m.role, joined_at: m.joined_at, weekWins: w.get(m.user_id) ?? 0, ...(pres.get(m.user_id) ?? { online: false, activity: null }) }))
    .sort((a: any, z: any) => Number(z.online) - Number(a.online) || z.weekWins - a.weekWins);
  const msgs = await db.from('club_messages').select('id,user_id,display_name,body,created_at').eq('club_id', data.clubId).order('created_at', { ascending: false }).limit(60);
  let requests: any[] = [];
  if (mine !== 'member') {
    const rq = await db.from('club_requests').select('id,user_id,kind,created_at').eq('club_id', data.clubId).eq('status', 'pending');
    const rc = await cards(db, (rq.data ?? []).map((r: any) => r.user_id));
    requests = (rq.data ?? []).map((r: any) => ({ requestId: r.id, kind: r.kind, at: r.created_at, ...rc.get(r.user_id) })).filter((r: any) => r.id);
  }
  const ct = await db.from('club_tournaments').select('tournament_id').eq('club_id', data.clubId);
  const tids = (ct.data ?? []).map((x: any) => x.tournament_id);
  const ts = tids.length ? await db.from('social_tournaments').select('id,title,status,starts_at,capacity,mode,winner_name').in('id', tids).order('starts_at', { ascending: false }) : { data: [] };
  const entries = tids.length ? await db.from('tournament_entries').select('tournament_id,user_id').in('tournament_id', tids) : { data: [] };
  const competitions = (ts.data ?? []).map((t: any) => ({ ...t, registered: (entries.data ?? []).filter((e: any) => e.tournament_id === t.id && e.user_id).length, joined: (entries.data ?? []).some((e: any) => e.tournament_id === t.id && e.user_id === me) }));
  return {
    ...base, members, requests, competitions, weekWins: members.reduce((s: number, m: any) => s + m.weekWins, 0), weekStart: since,
    messages: (msgs.data ?? []).reverse().filter((m: any) => !blocked.has(m.user_id)),
  };
});

const rpc = async (name: string, args: Record<string, unknown>, fallback: string) => { const r = await (await sdb()).rpc(name, args); if (r.error) fail(r.error, fallback); return r.data; };
export const clubCreate = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ name: z.string().trim().min(LIMITS.clubNameMin).max(LIMITS.clubNameMax), logo, description: z.string().trim().max(200), joinMode: z.enum(['public', 'invite_only']), maxMembers: z.number().int().min(2).max(LIMITS.clubMax) }).parse(v))
  .handler(async ({ context, data }) => { enforceRateLimit('club-create', context.userId, 3, 3_600_000); return { id: (await rpc('club_create', { me: context.userId, n: data.name, lg: data.logo, descr: data.description, jm: data.joinMode, mx: data.maxMembers }, 'Could not create the club.')) as string }; });
export const clubJoin = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => id.parse(v))
  .handler(async ({ context, data }) => { enforceRateLimit('club-join', context.userId, 10, 60_000); return { result: (await rpc('club_join', { me: context.userId, cid: data.clubId }, 'Could not join.')) as 'joined' | 'requested' }; });
/** Staff answer a join request; the invited player answers an invitation. */
export const clubRequestRespond = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ requestId: z.string().uuid(), approve: z.boolean() }).parse(v))
  .handler(async ({ context, data }) => { enforceRateLimit('club-respond', context.userId, 30, 60_000); await rpc('club_request_respond', { me: context.userId, rid: data.requestId, approve: data.approve }, 'Could not answer.'); return true; });
export const clubInvite = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ clubId: z.string().uuid(), userId: z.string().uuid() }).parse(v))
  .handler(async ({ context, data }) => { enforceRateLimit('club-invite', context.userId, 10, 60_000); await rpc('club_invite', { me: context.userId, cid: data.clubId, target: data.userId }, 'Could not invite.'); return true; });
export const clubKick = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ clubId: z.string().uuid(), userId: z.string().uuid() }).parse(v))
  .handler(async ({ context, data }) => { enforceRateLimit('club-kick', context.userId, 20, 60_000); await rpc('club_kick', { me: context.userId, cid: data.clubId, target: data.userId }, 'Could not remove.'); return true; });
export const clubSetRole = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ clubId: z.string().uuid(), userId: z.string().uuid(), role: z.enum(['admin', 'member']) }).parse(v))
  .handler(async ({ context, data }) => { enforceRateLimit('club-role', context.userId, 20, 60_000); await rpc('club_set_role', { me: context.userId, cid: data.clubId, target: data.userId, new_role: data.role }, 'Could not change the role.'); return true; });
export const clubTransfer = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ clubId: z.string().uuid(), userId: z.string().uuid() }).parse(v))
  .handler(async ({ context, data }) => { enforceRateLimit('club-transfer', context.userId, 5, 60_000); await rpc('club_transfer', { me: context.userId, cid: data.clubId, target: data.userId }, 'Could not transfer.'); return true; });
export const clubLeave = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => id.parse(v))
  .handler(async ({ context, data }) => { enforceRateLimit('club-leave', context.userId, 10, 60_000); await rpc('club_leave', { me: context.userId, cid: data.clubId }, 'Could not leave.'); return true; });

/** Club chat: members only, 200 characters, 5 messages per 10 seconds, bad words masked. */
export const clubSendMessage = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ clubId: z.string().uuid(), body: z.string().trim().min(1).max(LIMITS.chatMax) }).parse(v))
  .handler(async ({ context, data }) => {
    enforceRateLimit('chat', context.userId, LIMITS.chatBurst, LIMITS.chatWindowMs);
    const db = await sdb();
    const m = await db.from('club_members').select('user_id').eq('club_id', data.clubId).eq('user_id', context.userId).maybeSingle();
    if (!m.data) throw new Error('Only club members can chat.');
    const name = (await cards(db, [context.userId])).get(context.userId)?.name ?? 'Player';
    const r = await db.from('club_messages').insert({ club_id: data.clubId, user_id: context.userId, display_name: name, body: await filterChat(data.body) });
    if (r.error) throw new Error('Message not sent.');
    return true;
  });

/** A friendly competition: the OWNER creates a free tournament in the existing tournament system (club members only, no entry coins, no coin prizes). */
export const clubCompetitionCreate = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ clubId: z.string().uuid(), title: z.string().trim().min(3).max(50), mode: z.number().int(), capacity: z.number().int(), seats: z.number().int(), turnSeconds: z.number().int(), startsAt: z.string() }).strict().parse(v))
  .handler(async ({ context, data }) => {
    enforceRateLimit('club-competition', context.userId, 5, 3_600_000);
    const tid = await rpc('club_tournament_create', { me: context.userId, cid: data.clubId, payload: { title: data.title, mode: data.mode, capacity: data.capacity, seats_per_table: data.seats, turn_seconds: data.turnSeconds, starts_at: new Date(data.startsAt).toISOString() } }, 'Could not create the competition.');
    const db = await sdb(); const mem = await db.from('club_members').select('user_id').eq('club_id', data.clubId).neq('user_id', context.userId);
    if ((mem.data ?? []).length) await db.from('notifications').insert((mem.data ?? []).map((m: any) => ({ user_id: m.user_id, kind: 'club_news', title: 'Club competition', body: `New friendly competition: ${data.title}`, data: { club: data.clubId, tournament: tid } })));
    return { id: tid as string };
  });
