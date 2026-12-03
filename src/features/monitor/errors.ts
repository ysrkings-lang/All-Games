// Pure helpers for error logging.
export type Severity = 'error' | 'warn';
/** A deliberate, player-facing refusal ("Not enough coins", validation) is a warning; a crash or a failed dependency is an error. */
export function classifyError(e: unknown): Severity {
  if (e && typeof e === 'object' && 'statusCode' in e && Number((e as any).statusCode) < 500) return 'warn';
  if (e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError || e instanceof SyntaxError) return 'error';
  const m = e instanceof Error ? e.message : String(e);
  if (/ECONN|ETIMEDOUT|fetch failed|socket hang up|database|supabase|postgres|internal|unexpected|undefined|null/i.test(m)) return 'error';
  return 'warn';
}
/** Short, safe text: no emails, no long tokens, no absolute disk paths. */
export function scrub(text: string, max: number): string {
  return text.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]').replace(/[A-Za-z0-9_\-.]{40,}/g, '…').replace(/(?:[A-Za-z]:)?[\\/][\w .\\/-]*?[\\/](node_modules|src|\.output)[\\/]/g, '$1/').slice(0, max);
}
export const trimStack = (e: unknown): string | null => (e instanceof Error && e.stack ? scrub(e.stack.split('\n').slice(0, 8).join('\n'), 2000) : null);
/** The user id inside a Bearer token (NOT verified: it is only hashed for the log). */
export function userIdFromAuthHeader(h: string | null | undefined): string | null {
  const t = h?.replace(/^Bearer\s+/i, ''); const p = t?.split('.')[1]; if (!p) return null;
  try { const j = JSON.parse(Buffer.from(p.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); return typeof j.sub === 'string' ? j.sub : null; } catch { return null; }
}
