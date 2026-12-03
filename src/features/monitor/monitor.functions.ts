import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { adminDb, isMissingObject, requireAdmin, writeAudit } from '@/features/admin/guard.server';
import { BUILD_VERSION } from './health';
import { telegramConfigured } from '@/server/telegram';

/** /admin/health: response times per function (this process), errors, database ping, worker tasks, memory, uptime, build version. */
export const adminHealth = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<any> => {
  await requireAdmin(context); const db = await adminDb(); const { stats, startedAt } = await import('./monitor.server');
  const t0 = performance.now(); const ping = await db.from('profiles').select('id').limit(1); const dbMs = Math.round(performance.now() - t0);
  const hour = new Date(Date.now() - 3_600_000).toISOString(); const day = new Date(Date.now() - 86_400_000).toISOString();
  const count = async (q: any) => { const r = await q; return r.error ? null : r.count ?? 0; };
  const errors1h = await count(db.from('app_errors').select('id', { count: 'exact', head: true }).eq('severity', 'error').gte('created_at', hour));
  const errors24h = await count(db.from('app_errors').select('id', { count: 'exact', head: true }).eq('severity', 'error').gte('created_at', day));
  const open = await count(db.from('app_errors').select('id', { count: 'exact', head: true }).eq('solved', false));
  const w = await db.from('worker_runs').select('task,last_run_at,last_ok_at,last_error,fail_streak,runs,fails').order('task');
  const mem = process.memoryUsage();
  return {
    version: BUILD_VERSION(), uptimeSeconds: Math.round(process.uptime()), startedAt: new Date(startedAt).toISOString(), node: process.version,
    memory: { rssMb: Math.round(mem.rss / 1048576), heapMb: Math.round(mem.heapUsed / 1048576) },
    db: { ok: !ping.error, ms: dbMs }, functions: stats.snapshot().slice(0, 60),
    errors: { lastHour: errors1h, last24h: errors24h, open, needsMigration: errors1h === null },
    worker: { tasks: w.error ? [] : w.data ?? [], needsMigration: !!w.error && isMissingObject(w.error) },
    telegram: telegramConfigured(),
  };
});

export const adminErrorsList = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ status: z.enum(['open', 'solved', 'all']).default('open'), severity: z.enum(['error', 'warn', 'all']).default('all'), page: z.number().int().min(0).max(1000).default(0) }).parse(v))
  .handler(async ({ context, data }): Promise<any> => {
    await requireAdmin(context); const db = await adminDb(); const size = 50;
    let q = db.from('app_errors').select('id,created_at,kind,severity,source,user_hash,message,stack,solved,solved_at', { count: 'exact' }).order('created_at', { ascending: false }).range(data.page * size, data.page * size + size - 1);
    if (data.status !== 'all') q = q.eq('solved', data.status === 'solved'); if (data.severity !== 'all') q = q.eq('severity', data.severity);
    const r = await q; if (r.error) return { rows: [], total: 0, pageSize: size, needsMigration: isMissingObject(r.error) };
    return { rows: r.data ?? [], total: r.count ?? 0, pageSize: size, needsMigration: false };
  });
export const adminErrorSolve = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ id: z.string().uuid(), solved: z.boolean() }).parse(v)).handler(async ({ context, data }) => {
    await requireAdmin(context); const db = await adminDb();
    const cur = await db.from('app_errors').select('id,source,solved').eq('id', data.id).maybeSingle(); if (!cur.data) throw new Error('Error not found.');
    const r = await db.from('app_errors').update({ solved: data.solved, solved_by: data.solved ? context.userId : null, solved_at: data.solved ? new Date().toISOString() : null }).eq('id', data.id);
    if (r.error) throw new Error('Could not update.');
    await writeAudit(db, context.userId, data.solved ? 'error_solved' : 'error_reopened', { target: data.id, before: { solved: cur.data.solved }, after: { solved: data.solved }, source: cur.data.source });
    return true;
  });
