import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { adminDb, isMissingObject, requireAdmin, writeAudit } from '@/features/admin/guard.server';

// Admin > Fraud. Players are shown by display name and customer ID only.
export const adminFraudList = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ status: z.enum(['open', 'ok', 'suspicious', 'ban', 'all']).default('open'), rule: z.number().int().min(0).max(5).default(0), page: z.number().int().min(0).max(1000).default(0) }).parse(v))
  .handler(async ({ context, data }): Promise<any> => {
    await requireAdmin(context); const db = await adminDb(); const size = 50;
    let q = db.from('fraud_flags').select('id,rule,user_id,other_user_id,reason,evidence,status,created_at,reviewed_at,review_note', { count: 'exact' }).order('created_at', { ascending: false }).range(data.page * size, data.page * size + size - 1);
    if (data.status !== 'all') q = q.eq('status', data.status); if (data.rule) q = q.eq('rule', data.rule);
    const r = await q; if (r.error) return { rows: [], total: 0, pageSize: size, needsMigration: isMissingObject(r.error) };
    const ids = [...new Set((r.data ?? []).flatMap((f: any) => [f.user_id, f.other_user_id]).filter(Boolean))] as string[];
    const p = ids.length ? await db.from('profiles').select('id,display_name,customer_id').in('id', ids) : { data: [] };
    const who = new Map<string, any>((p.data ?? []).map((x: any) => [x.id, { id: x.id, name: x.display_name, customerId: x.customer_id ?? '' }]));
    return { rows: (r.data ?? []).map((f: any) => ({ ...f, user: who.get(f.user_id) ?? null, other: who.get(f.other_user_id) ?? null, user_id: undefined, other_user_id: undefined })), total: r.count ?? 0, pageSize: size, needsMigration: false };
  });

/** The admin's decision: ok / suspicious / ban. Only "ban" touches the player, and only because an admin chose it (it uses the same audited suspend as the Players page; a reason is required). */
export const adminFraudReview = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ id: z.string().uuid(), status: z.enum(['ok', 'suspicious', 'ban', 'open']), note: z.string().trim().max(200).default('') }).parse(v))
  .handler(async ({ context, data }) => {
    await requireAdmin(context); const db = await adminDb();
    if (data.status === 'ban' && data.note.length < 5) throw new Error('Write the reason (at least 5 characters) before you ban.');
    const cur = await db.from('fraud_flags').select('id,rule,user_id,status').eq('id', data.id).maybeSingle(); if (!cur.data) throw new Error('Flag not found.');
    if (data.status === 'ban') {
      if (!cur.data.user_id) throw new Error('This flag has no player to suspend.');
      const s = await db.rpc('manage_social_operations', { actor: context.userId, payload: { action: 'suspend', user_id: cur.data.user_id, suspended: true, reason: `Fraud flag: ${data.note}`.slice(0, 200) } });
      if (s.error) throw new Error(s.error.message);
    }
    const r = await db.from('fraud_flags').update({ status: data.status, review_note: data.note || null, reviewed_by: context.userId, reviewed_at: new Date().toISOString() }).eq('id', data.id);
    if (r.error) throw new Error('Could not save the decision.');
    await writeAudit(db, context.userId, 'fraud_review', { target: data.id, before: { status: cur.data.status }, after: { status: data.status }, reason: data.note, rule: cur.data.rule });
    return true;
  });
