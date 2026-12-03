import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { buildGameHistory, type GameHistory, type LedgerRow } from './classify';

/** How far back the dashboard looks. */
export const HISTORY_DAYS = 90;
const PAGE = 1000; const MAX_PAGES = 5;

/** The signed-in player's wins and losses in all four games, worked out from THEIR OWN coin ledger (the database only lets a player read their own rows). */
export const myGameHistory = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<GameHistory & { days: number; truncated: boolean }> => {
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString();
  const rows: LedgerRow[] = []; let truncated = false;
  for (let p = 0; p < MAX_PAGES; p++) {
    const r = await context.supabase.from('coin_ledger').select('amount,reason,reference,created_at').eq('user_id', context.userId).gte('created_at', since).order('created_at', { ascending: false }).range(p * PAGE, p * PAGE + PAGE - 1);
    if (r.error) throw new Error('Your game history could not be loaded.');
    rows.push(...((r.data ?? []) as LedgerRow[]));
    if ((r.data ?? []).length < PAGE) break;
    if (p === MAX_PAGES - 1) truncated = true;
  }
  return { ...buildGameHistory(rows), days: HISTORY_DAYS, truncated };
});
