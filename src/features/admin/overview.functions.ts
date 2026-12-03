import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { adminDb, isMissingObject, requireAdmin, startOfUtcDay } from './guard.server';

declare const __BUILD_TIME__: string | undefined;
const buildTime = (): string | null => (typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : null);
const day = (iso: string) => iso.slice(0, 10);
const lastDays = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.now() - (n - 1 - i) * 864e5).toISOString().slice(0, 10));

/** Admin Overview: numbers for the cards, the 7-day chart, the last 20 audit rows and the health line. Read only. */
export const adminOverview = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const today = startOfUtcDay(); const d7 = new Date(Date.now() - 7 * 864e5).toISOString(); const d6 = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10) + 'T00:00:00.000Z';
  const twoMin = new Date(Date.now() - 2 * 60_000).toISOString();
  const count = async (q: any): Promise<number | null> => { const r = await q; return r.error ? (isMissingObject(r.error) ? null : 0) : (r.count ?? 0); };
  const head = (t: string) => a.from(t).select('*', { count: 'exact', head: true });
  const t0 = Date.now(); await a.from('profiles').select('id', { head: true, count: 'exact' }).limit(1); const dbMs = Date.now() - t0;
  const [total, newToday, new7, pendingPay, pendingWd, openReports, openTickets, rummyToday, tpToday, avToday, rlToday] = await Promise.all([
    count(head('profiles')), count(head('profiles').gte('created_at', today)), count(head('profiles').gte('created_at', d7)),
    count(head('payment_requests').eq('status', 'pending')), count(head('withdrawal_requests').eq('status', 'pending')),
    count(head('player_reports').eq('status', 'open')), count(head('support_tickets').neq('status', 'closed')),
    count(head('player_session_history').gte('started_at', today)), count(head('tp_history').gte('created_at', today)),
    count(head('av_bets').eq('is_bot', false).gte('created_at', today)), count(head('rl_rounds').gte('created_at', today)),
  ]);
  const [logins, seen, tpSeen, signups, sess, audit, beat] = await Promise.all([
    a.from('login_history').select('user_id').gte('signed_in_at', today).limit(5000),
    a.from('player_session_history').select('user_id').gte('last_seen_at', twoMin).limit(2000),
    a.from('tp_seats').select('user_id').not('user_id', 'is', null).gte('last_seen_at', twoMin).limit(500),
    a.from('profiles').select('created_at').gte('created_at', d6).limit(10000),
    a.from('player_session_history').select('started_at').gte('started_at', d6).limit(10000),
    a.from('admin_audit').select('id,admin_id,action,details,created_at').order('created_at', { ascending: false }).limit(20),
    a.from('worker_heartbeat').select('at').eq('id', 1).maybeSingle(),
  ]);
  const ids = [...new Set<string>((audit.data ?? []).map((r: any) => r.admin_id).filter(Boolean))];
  const names = ids.length ? await a.from('profiles').select('id,display_name').in('id', ids) : { data: [] };
  const nameOf = Object.fromEntries((names.data ?? []).map((p: any) => [p.id, p.display_name]));
  const days = lastDays(7);
  const bucket = (rows: any[], key: string) => days.map((d) => rows.filter((r) => day(r[key]) === d).length);
  const online = new Set([...(seen.data ?? []), ...(tpSeen.data ?? [])].map((r: any) => r.user_id));
  return {
    players: { total, newToday, new7 },
    activeToday: new Set((logins.data ?? []).map((r: any) => r.user_id)).size,
    onlineNow: online.size,
    sessionsToday: { rummy: rummyToday, teenpatti: tpToday, aviator: avToday, roulette: rlToday },
    pending: { payments: pendingPay, withdrawals: pendingWd, reports: openReports, tickets: openTickets },
    audit: (audit.data ?? []).map((r: any) => ({ ...r, adminName: nameOf[r.admin_id] ?? 'Admin' })),
    health: { dbMs, workerAt: beat.error ? null : (beat.data?.at ?? null), workerKnown: !beat.error, buildTime: buildTime() },
    chart: { days, signups: bucket(signups.data ?? [], 'created_at'), sessions: bucket(sess.data ?? [], 'started_at') },
  };
});

const auditInput = z.object({ search: z.string().trim().max(60).optional(), action: z.string().trim().max(60).optional(), page: z.number().int().min(0).max(100000).default(0) });
/** The full audit log, newest first, 50 a page, with an optional filter by action text. */
export const adminAuditLog = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => auditInput.parse(v ?? {})).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb(); const size = 50;
  let q = a.from('admin_audit').select('id,admin_id,action,details,created_at', { count: 'exact' }).order('created_at', { ascending: false }).range(data.page * size, data.page * size + size - 1);
  if (data.action) q = q.ilike('action', `%${data.action.replace(/[%_,()]/g, ' ')}%`);
  const r = await q; if (r.error) throw new Error(r.error.message);
  const ids = [...new Set<string>((r.data ?? []).flatMap((x: any) => [x.admin_id, x.details?.target, x.details?.user_id]).filter((v: any) => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v)))];
  const names = ids.length ? await a.from('profiles').select('id,display_name').in('id', ids) : { data: [] };
  const nameOf = Object.fromEntries((names.data ?? []).map((p: any) => [p.id, p.display_name]));
  const rows = (r.data ?? []).map((x: any) => ({ ...x, adminName: nameOf[x.admin_id] ?? 'Admin', targetName: nameOf[x.details?.target] ?? nameOf[x.details?.user_id] ?? null }));
  const needle = (data.search ?? '').toLowerCase();
  return { rows: needle ? rows.filter((x: any) => JSON.stringify(x).toLowerCase().includes(needle)) : rows, total: r.count ?? 0, page: data.page, pageSize: size };
});
