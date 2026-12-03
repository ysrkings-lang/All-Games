// Pure helpers for the admin Players tab: how a player signs in and how their record reads.
export interface PlayerLogin { email: string | null; providers: string[]; lastSignInAt: string | null; createdAt: string | null }
export interface PlayerStats { played: number; won: number }

const ADMIN_LOGIN_SUFFIX = '@admin.jsk.local';
const PROVIDER_NAMES: Record<string, string> = { email: 'Email + password', google: 'Google', 'custom:lovable': 'Lovable' };

/** Providers of an auth user, from its identities (preferred) or app_metadata. */
export function providersOf(user: { identities?: { provider: string }[] | null; app_metadata?: { providers?: string[] } | null }): string[] {
  const fromIdentities = (user.identities ?? []).map((i) => i.provider);
  const list = fromIdentities.length ? fromIdentities : (user.app_metadata?.providers ?? []);
  return [...new Set(list)];
}
export function providersLabel(providers: string[]): string {
  if (!providers.length) return 'No sign-in method';
  return providers.map((p) => PROVIDER_NAMES[p] ?? p).join(' + ');
}
/** Admin accounts sign in with a username; show that instead of the internal address. */
export function loginName(email: string | null): string {
  if (!email) return 'No email';
  return email.endsWith(ADMIN_LOGIN_SUFFIX) ? `${email.slice(0, -ADMIN_LOGIN_SUFFIX.length)} (admin username)` : email;
}
export function whenLabel(iso: string | null): string {
  if (!iso) return 'never';
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 'unknown' : new Date(t).toLocaleString();
}
/** One readable line: "a@b.com · Google · last login 27/11/2026, 3:57 pm". */
export function describeLogin(login: PlayerLogin): string {
  return `${loginName(login.email)} · ${providersLabel(login.providers)} · last login ${whenLabel(login.lastSignInAt)}`;
}
/** Games played and won per player id, from result statements (result 'Won' counts as a win). */
export function tallyResults(ids: string[], rows: { user_id: string; result: string }[]): Record<string, PlayerStats> {
  const stats: Record<string, PlayerStats> = Object.fromEntries(ids.map((id) => [id, { played: 0, won: 0 }]));
  for (const r of rows) {
    const s = stats[r.user_id];
    if (!s) continue;
    s.played += 1;
    if (r.result === 'Won') s.won += 1;
  }
  return stats;
}
