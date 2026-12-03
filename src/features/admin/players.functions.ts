import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { adminDb, cleanTerm, isMissingObject, requireAdmin } from './guard.server';

const listInput = z.object({
  search: z.string().trim().max(80).optional(),
  status: z.enum(['all', 'active', 'suspended']).default('all'),
  joinedFrom: z.string().trim().max(10).optional(), joinedTo: z.string().trim().max(10).optional(),
  seen: z.enum(['all', '1d', '7d', '30d']).default('all'),
  page: z.number().int().min(0).max(100000).default(0),
});
const SEEN_DAYS = { '1d': 1, '7d': 7, '30d': 30 } as const;

/** Players: paged list (50 a page) with search by name / customer ID / player id and filters for status, joined date and last seen. */
export const adminPlayersList = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => listInput.parse(v ?? {})).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb(); const size = 50; const term = cleanTerm(data.search ?? '');
  const restricted = await a.from('player_restrictions').select('user_id').eq('suspended', true);
  const suspendedIds: string[] = (restricted.data ?? []).map((r: any) => r.user_id);
  let seenIds: string[] | null = null;
  if (data.seen !== 'all') {
    const cutoff = new Date(Date.now() - SEEN_DAYS[data.seen] * 864e5).toISOString();
    const [l, s] = await Promise.all([a.from('login_history').select('user_id').gte('signed_in_at', cutoff).limit(5000), a.from('player_session_history').select('user_id').gte('last_seen_at', cutoff).limit(5000)]);
    seenIds = [...new Set<string>([...(l.data ?? []), ...(s.data ?? [])].map((r: any) => r.user_id))];
  }
  const build = (filters: string[]) => {
    let q = a.from('profiles').select('id,display_name,customer_id,created_at', { count: 'exact' });
    if (term && filters.length) q = q.or(filters.join(','));
    if (data.joinedFrom) q = q.gte('created_at', `${data.joinedFrom}T00:00:00.000Z`);
    if (data.joinedTo) q = q.lte('created_at', `${data.joinedTo}T23:59:59.999Z`);
    if (data.status === 'suspended') q = q.in('id', suspendedIds.length ? suspendedIds : ['00000000-0000-0000-0000-000000000000']);
    if (data.status === 'active' && suspendedIds.length) q = q.not('id', 'in', `(${suspendedIds.join(',')})`);
    if (seenIds) q = q.in('id', seenIds.length ? seenIds : ['00000000-0000-0000-0000-000000000000']);
    return q.order('created_at', { ascending: false }).range(data.page * size, data.page * size + size - 1);
  };
  const isUuid = z.string().uuid().safeParse(term).success;
  const filters = term ? [`display_name.ilike.*${term}*`, `customer_id.ilike.*${term}*`, ...(isUuid ? [`id.eq.${term}`] : [])] : [];
  let r = await build(filters);
  if (r.error && isMissingObject(r.error)) r = await build(term ? [`display_name.ilike.*${term}*`] : []);   // no customer_id column yet
  if (r.error) throw new Error(r.error.message);
  const ids = (r.data ?? []).map((p: any) => p.id);
  const [w, last, sess] = ids.length ? await Promise.all([
    a.from('wallets').select('user_id,coins,locked_paid_coins').in('user_id', ids),
    a.from('login_history').select('user_id,signed_in_at').in('user_id', ids).order('signed_in_at', { ascending: false }).limit(2000),
    a.from('player_session_history').select('user_id,last_seen_at').in('user_id', ids).order('last_seen_at', { ascending: false }).limit(2000),
  ]) : [{ data: [] }, { data: [] }, { data: [] }];
  const wallet = Object.fromEntries((w.data ?? []).map((x: any) => [x.user_id, x]));
  const seen: Record<string, string> = {};
  for (const x of [...(last.data ?? []).map((l: any) => [l.user_id, l.signed_in_at]), ...(sess.data ?? []).map((s: any) => [s.user_id, s.last_seen_at])] as [string, string][]) if (!seen[x[0]] || x[1] > seen[x[0]]!) seen[x[0]] = x[1];
  const susp = new Set(suspendedIds);
  return {
    rows: (r.data ?? []).map((p: any) => ({ id: p.id, name: p.display_name, customerId: p.customer_id ?? null, joinedAt: p.created_at, coins: wallet[p.id]?.coins ?? 0, locked: wallet[p.id]?.locked_paid_coins ?? 0, suspended: susp.has(p.id), lastSeen: seen[p.id] ?? null })),
    total: r.count ?? 0, page: data.page, pageSize: size,
  };
});

const profileInput = z.object({ id: z.string().uuid() });
/** One player: balance, the last 50 ledger rows, per-game stats, sign-ins, sessions, reports and tickets. Read only. */
export const adminPlayerProfile = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => profileInput.parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb(); const id = data.id;
  const [profile, wallet, ledger, restriction, logins, sessions, reports, tickets, statements, tp, avBets, rl, snapshot] = await Promise.all([
    a.from('profiles').select('*').eq('id', id).maybeSingle(),
    a.from('wallets').select('coins,locked_paid_coins').eq('user_id', id).maybeSingle(),
    a.from('coin_ledger').select('id,amount,reason,reference,created_at').eq('user_id', id).order('created_at', { ascending: false }).limit(50),
    a.from('player_restrictions').select('suspended,reason,updated_at,admin_id').eq('user_id', id).maybeSingle(),
    a.from('login_history').select('signed_in_at,method').eq('user_id', id).order('signed_in_at', { ascending: false }).limit(20),
    a.from('player_session_history').select('room_id,started_at,ended_at,last_seen_at').eq('user_id', id).order('started_at', { ascending: false }).limit(20),
    a.from('player_reports').select('id,kind,body,status,resolution,created_at').eq('user_id', id).order('created_at', { ascending: false }).limit(20),
    a.from('support_tickets').select('id,subject,status,priority,created_at').eq('user_id', id).order('created_at', { ascending: false }).limit(20),
    a.from('game_result_statements').select('result').eq('user_id', id).limit(5000),
    a.from('tp_players').select('games_played,games_won,games_lost,total_winnings,status').eq('id', id).maybeSingle(),
    a.from('av_bets').select('status,amount,payout').eq('user_id', id).limit(5000),
    a.from('rl_stats').select('rounds_played,bets_placed,bets_won,chips_used,chips_won').eq('user_id', id).maybeSingle(),
    a.from('wallet_reset_0032').select('old_coins,old_teenpatti,old_aviator,old_roulette,locked_paid_coins').eq('user_id', id).maybeSingle(),
  ]);
  if (!profile.data) throw new Error('Player not found.');
  const u = await a.auth.admin.getUserById(id);
  const stm = statements.data ?? []; const bets = avBets.data ?? [];
  return {
    profile: { id, name: profile.data.display_name, customerId: profile.data.customer_id ?? null, joinedAt: profile.data.created_at, email: u.data?.user?.email ?? null },
    wallet: wallet.data ?? { coins: 0, locked_paid_coins: 0 },
    ledger: ledger.data ?? [], restriction: restriction.data ?? null,
    stats: {
      rummy: { played: stm.length, won: stm.filter((x: any) => x.result === 'Won').length },
      teenpatti: tp.data ?? null,
      aviator: { bets: bets.length, cashedOut: bets.filter((b: any) => b.status === 'cashed_out').length, staked: bets.reduce((s: number, b: any) => s + Number(b.amount ?? 0), 0), paid: bets.reduce((s: number, b: any) => s + Number(b.payout ?? 0), 0) },
      roulette: rl.data ?? null,
    },
    logins: logins.data ?? [], sessions: sessions.data ?? [], reports: reports.data ?? [], tickets: tickets.error ? [] : (tickets.data ?? []),
    snapshot: snapshot.error ? null : (snapshot.data ?? null),
  };
});
