// Server only. The two things every admin server function does: (1) check the admin role on the SERVER, (2) write admin_audit (who, what, before -> after).
export interface AdminContext { supabase: any; userId: string }

/** Throws unless the signed-in person has the admin role (checked in the database with has_role). */
export async function requireAdmin(context: AdminContext): Promise<void> {
  const role = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (role.error || !role.data) throw new Error('Admin access required.');
}
export async function adminDb(): Promise<any> {
  return (await import('@/integrations/supabase/client.server')).supabaseAdmin as any;
}
export interface AuditDetails { target?: string | null; before?: unknown; after?: unknown; reason?: string; [k: string]: unknown }
/** What goes into admin_audit.details: the target, the value before, the value after and the reason. Pure, so it is unit-tested. */
export function auditPayload(details: AuditDetails): Record<string, unknown> {
  const { target, before, after, reason, ...rest } = details;
  return { ...rest, target: target ?? null, before: before ?? null, after: after ?? null, ...(reason ? { reason } : {}) };
}
/** Records one admin write. Throws if the entry cannot be saved (the change itself has already happened, the message says so). */
export async function writeAudit(db: any, adminId: string, action: string, details: AuditDetails): Promise<void> {
  const r = await db.from('admin_audit').insert({ admin_id: adminId, action, details: auditPayload(details) });
  if (r.error) throw new Error(`The change was saved, but its audit entry could not be written: ${r.error.message}`);
}
export const startOfUtcDay = (d: Date = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
/** Cleans text that goes into a PostgREST or() filter (characters with a meaning there become spaces). */
export const cleanTerm = (s: string) => s.replace(/[,()*%\\"]/g, ' ').trim().slice(0, 80);
/** A table that may not exist yet (migration 0035 not applied): true when the error only says "no such table / column / function". */
export const isMissingObject = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === '42703' || e.code === 'PGRST202' || e.code === '42883' || /could not find the table|does not exist/i.test(e.message ?? ''));
