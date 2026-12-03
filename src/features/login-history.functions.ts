import { createServerFn } from '@tanstack/react-start';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { LOGIN_HISTORY_PAGE_SIZE, type LoginHistoryRow } from './login-history';
import { isCustomerId, isMissingCustomerIdColumn, playerSearchFilters } from './customer-id';

const input = z.object({
  search: z.string().trim().max(100).optional(),
  page: z.number().int().min(0).max(100000).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
}).optional();

/** Sign-in history, newest first, 50 per page. Admin only (the table itself is also admin-read-only through RLS). */
export const adminLoginHistory = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((v: unknown) => input.parse(v)).handler(async ({ context, data }) => {
  const role = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (role.error || !role.data) throw new Error('Admin access required.');
  // login_history is newer than the generated database types, so it is read through an untyped client.
  const db = context.supabase as unknown as SupabaseClient;
  const page = data?.page ?? 0;
  const from = page * LOGIN_HISTORY_PAGE_SIZE;
  // Same safe search as the Players tab: player name (ilike) or exact player id.
  const term = (data?.search ?? '').replace(/[,()*%\\"]/g, ' ').trim();
  let userIds: string[] | null = null;
  if (term) {
    // By name, by exact player id, or by customer ID ("YG100023" finds exactly that player).
    const find = (f: string[]) => context.supabase.from('profiles').select('id').or(f.join(',')).limit(500);
    let found = await find(playerSearchFilters(term, z.string().uuid().safeParse(term).success));
    if (found.error && isMissingCustomerIdColumn(found.error)) found = await find([`display_name.ilike.*${term}*`]); // column not there yet
    if (found.error) throw new Error(found.error.message);
    userIds = (found.data ?? []).map((p) => p.id);
    if (!userIds.length) return { rows: [] as LoginHistoryRow[], names: {} as Record<string, string>, customerIds: {} as Record<string, string>, total: 0, page, hasMore: false };
  }
  let query = db.from('login_history').select('id,user_id,signed_in_at,method', { count: 'exact' }).order('signed_in_at', { ascending: false }).range(from, from + LOGIN_HISTORY_PAGE_SIZE - 1);
  if (userIds) query = query.in('user_id', userIds);
  if (data?.from) query = query.gte('signed_in_at', data.from);
  if (data?.to) query = query.lte('signed_in_at', data.to);
  const result = await query;
  if (result.error) throw new Error(result.error.message);
  const rows = (result.data ?? []) as LoginHistoryRow[];
  const ids = [...new Set(rows.map((r) => r.user_id))];
  // Names and customer IDs (the customer_id column is newer than the generated types, and may not exist before migration 0018 is applied).
  const loose = context.supabase as unknown as SupabaseClient;
  let nameRows: { data: Array<{ id: string; display_name: string; customer_id?: string }> | null; error: { code?: string; message?: string } | null } = { data: [], error: null };
  if (ids.length) {
    nameRows = await loose.from('profiles').select('id,display_name,customer_id').in('id', ids);
    if (nameRows.error && isMissingCustomerIdColumn(nameRows.error)) nameRows = await loose.from('profiles').select('id,display_name').in('id', ids);
  }
  if (nameRows.error) throw new Error(nameRows.error.message ?? 'Unable to load names.');
  const names: Record<string, string> = Object.fromEntries((nameRows.data ?? []).map((p) => [p.id, p.display_name]));
  const customerIds: Record<string, string> = Object.fromEntries((nameRows.data ?? []).flatMap((p) => (isCustomerId(p.customer_id) ? [[p.id, p.customer_id]] : [])));
  const total = result.count ?? rows.length;
  return { rows, names, customerIds, total, page, hasMore: from + rows.length < total };
});
