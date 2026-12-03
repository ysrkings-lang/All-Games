import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { enforceRateLimit } from '@/server/rate-limit';
import { adminDb, isMissingObject, requireAdmin, writeAudit } from './guard.server';

const NEEDS = 'The help desk needs migration 0035 (not applied yet).';
const body = z.string().trim().min(1).max(4000);

// ---------------- the player's side: Help page ----------------
export const createSupportTicket = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ subject: z.string().trim().min(3).max(120), category: z.enum(['general', 'payment', 'game', 'account', 'dispute']), body }).parse(v))
  .handler(async ({ context, data }): Promise<any> => {
    enforceRateLimit('ticket', context.userId, 5, 3_600_000);
    const a = await adminDb();
    const t = await a.from('support_tickets').insert({ user_id: context.userId, subject: data.subject, category: data.category }).select('id').single();
    if (t.error) throw new Error(isMissingObject(t.error) ? NEEDS : 'Could not create the ticket.');
    const m = await a.from('support_messages').insert({ ticket_id: t.data.id, author_id: context.userId, from_admin: false, body: data.body });
    if (m.error) throw new Error('Could not save your message.');
    return { id: t.data.id };
  });
export const mySupportTickets = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  const a = await adminDb();
  const r = await a.from('support_tickets').select('id,subject,category,status,priority,created_at,updated_at').eq('user_id', context.userId).order('updated_at', { ascending: false }).limit(50);
  if (r.error) return { tickets: [], needsMigration: isMissingObject(r.error) };
  return { tickets: r.data ?? [], needsMigration: false };
});
/** The player's own ticket and its replies. Someone else's ticket id answers "not found". */
export const mySupportThread = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ context, data }): Promise<any> => {
  const a = await adminDb();
  const t = await a.from('support_tickets').select('id,subject,category,status,priority,created_at').eq('id', data.id).eq('user_id', context.userId).maybeSingle();
  if (!t.data) throw new Error('Ticket not found.');
  const m = await a.from('support_messages').select('id,from_admin,body,created_at').eq('ticket_id', data.id).order('created_at');
  return { ticket: t.data, messages: m.data ?? [] };
});
export const replyToMyTicket = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ id: z.string().uuid(), body }).parse(v)).handler(async ({ context, data }): Promise<any> => {
  enforceRateLimit('ticket-reply', context.userId, 10, 600_000);
  const a = await adminDb();
  const t = await a.from('support_tickets').select('id,status').eq('id', data.id).eq('user_id', context.userId).maybeSingle();
  if (!t.data) throw new Error('Ticket not found.'); if (t.data.status === 'closed') throw new Error('This ticket is closed. Please open a new one.');
  const m = await a.from('support_messages').insert({ ticket_id: data.id, author_id: context.userId, from_admin: false, body: data.body });
  if (m.error) throw new Error('Could not save your message.');
  await a.from('support_tickets').update({ updated_at: new Date().toISOString(), status: t.data.status === 'in_progress' ? 'in_progress' : 'open' }).eq('id', data.id);
  return { ok: true };
});

// ---------------- the admin's side: one inbox for tickets and player reports ----------------
export const adminSupportInbox = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ status: z.enum(['all', 'open', 'in_progress', 'closed']).default('all') }).parse(v ?? {})).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  let tq = a.from('support_tickets').select('id,user_id,subject,category,status,priority,created_at,updated_at').order('updated_at', { ascending: false }).limit(200);
  if (data.status !== 'all') tq = tq.eq('status', data.status);
  const [tickets, reports] = await Promise.all([tq, a.from('player_reports').select('id,user_id,kind,body,room_id,status,resolution,created_at').order('created_at', { ascending: false }).limit(100)]);
  const ids = [...new Set<string>([...(tickets.data ?? []), ...(reports.data ?? [])].map((x: any) => x.user_id))];
  const names = ids.length ? await a.from('profiles').select('id,display_name').in('id', ids) : { data: [] };
  const nm = Object.fromEntries((names.data ?? []).map((p: any) => [p.id, p.display_name]));
  const rank: Record<string, number> = { high: 0, normal: 1, low: 2 };
  const trows = (tickets.error ? [] : (tickets.data ?? [])).map((t: any) => ({ ...t, item: 'ticket', playerName: nm[t.user_id] ?? 'Player' }))
    .sort((x: any, y: any) => (x.status === 'closed' ? 1 : 0) - (y.status === 'closed' ? 1 : 0) || (rank[x.priority] ?? 1) - (rank[y.priority] ?? 1));
  const rrows = (reports.data ?? []).filter((r: any) => data.status === 'all' || (data.status === 'closed' ? r.status !== 'open' : r.status === 'open')).map((r: any) => ({ ...r, item: 'report', playerName: nm[r.user_id] ?? 'Player' }));
  return { tickets: trows, reports: rrows, needsMigration: !!tickets.error && isMissingObject(tickets.error) };
});
export const adminSupportThread = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ id: z.string().uuid() }).parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const t = await a.from('support_tickets').select('*').eq('id', data.id).maybeSingle(); if (!t.data) throw new Error('Ticket not found.');
  const [m, p] = await Promise.all([a.from('support_messages').select('id,from_admin,body,created_at').eq('ticket_id', data.id).order('created_at'), a.from('profiles').select('display_name').eq('id', t.data.user_id).maybeSingle()]);
  return { ticket: t.data, playerName: p.data?.display_name ?? 'Player', messages: m.data ?? [] };
});
export const adminSupportReply = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ id: z.string().uuid(), body }).parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const t = await a.from('support_tickets').select('id,status,user_id').eq('id', data.id).maybeSingle(); if (!t.data) throw new Error('Ticket not found.');
  const m = await a.from('support_messages').insert({ ticket_id: data.id, author_id: context.userId, from_admin: true, body: data.body });
  if (m.error) throw new Error(m.error.message);
  const after = t.data.status === 'open' ? 'in_progress' : t.data.status;
  await a.from('support_tickets').update({ status: after, updated_at: new Date().toISOString() }).eq('id', data.id);
  await writeAudit(a, context.userId, 'support_reply', { target: t.data.user_id, ticket: data.id, before: { status: t.data.status }, after: { status: after, reply: data.body.slice(0, 200) } });
  return { ok: true };
});
export const adminSupportUpdate = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => z.object({ id: z.string().uuid(), status: z.enum(['open', 'in_progress', 'closed']), priority: z.enum(['low', 'normal', 'high']) }).parse(v)).handler(async ({ context, data }): Promise<any> => {
  await requireAdmin(context);
  const a = await adminDb();
  const t = await a.from('support_tickets').select('id,status,priority,user_id').eq('id', data.id).maybeSingle(); if (!t.data) throw new Error('Ticket not found.');
  const r = await a.from('support_tickets').update({ status: data.status, priority: data.priority, updated_at: new Date().toISOString() }).eq('id', data.id);
  if (r.error) throw new Error(r.error.message);
  await writeAudit(a, context.userId, 'support_update', { target: t.data.user_id, ticket: data.id, before: { status: t.data.status, priority: t.data.priority }, after: { status: data.status, priority: data.priority } });
  return { ok: true };
});
