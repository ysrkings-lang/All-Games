// Pure helpers for the admin "Logins" tab.
import { providersLabel, whenLabel } from './player-login';

export const LOGIN_HISTORY_PAGE_SIZE = 50;
/** Sign-ins are only recorded from the day the history table was added; earlier ones were never kept. */
export const LOGIN_HISTORY_STARTED = '27 Nov 2026';

export interface LoginHistoryRow { id: string; user_id: string; signed_in_at: string; method: string }

export function methodLabel(method: string): string {
  return method === 'unknown' ? 'Unknown' : providersLabel([method]);
}
/** Turns two <input type="date"> values (YYYY-MM-DD, local time) into ISO bounds covering whole days. */
export function dayBounds(from: string, to: string): { from?: string; to?: string } {
  const out: { from?: string; to?: string } = {};
  const start = from ? new Date(`${from}T00:00:00`) : null;
  const end = to ? new Date(`${to}T23:59:59.999`) : null;
  if (start && !Number.isNaN(start.getTime())) out.from = start.toISOString();
  if (end && !Number.isNaN(end.getTime())) out.to = end.toISOString();
  return out;
}
/** Distinct player ids on a page, for the email lookup. */
export function uniqueUserIds(rows: Pick<LoginHistoryRow, 'user_id'>[]): string[] {
  return [...new Set(rows.map((r) => r.user_id))];
}
export { whenLabel };
