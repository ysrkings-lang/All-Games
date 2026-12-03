// Server only. Times every server-function call and logs errors (route / function, hashed user, trimmed stack) into app_errors.
import { createStats } from './stats';
import { classifyError, scrub, trimStack, type Severity } from './errors';
import { hashValue } from '@/features/analytics/hash.server';

const g = globalThis as unknown as { __jskStats?: ReturnType<typeof createStats>; __jskStarted?: number; __jskErrLog?: number[] };
export const stats = (g.__jskStats ??= createStats());
export const startedAt = (g.__jskStarted ??= Date.now());
const burst = (g.__jskErrLog ??= []);

/** Writes one app_errors row (and an 'error' event). At most 30 a minute, so an outage cannot flood the database; never throws. */
export async function logAppError(a: { source: string; error: unknown; userId?: string | null; kind?: 'server' | 'worker' | 'client'; severity?: Severity }): Promise<void> {
  try {
    const now = Date.now(); while (burst.length && now - burst[0]! > 60_000) burst.shift();
    if (burst.length >= 30) return; burst.push(now);
    const sev = a.severity ?? classifyError(a.error); const message = scrub(a.error instanceof Error ? a.error.message : String(a.error), 500) || 'error';
    const db = (await import('@/integrations/supabase/client.server')).supabaseAdmin as any;
    await db.from('app_errors').insert({ kind: a.kind ?? 'server', severity: sev, source: a.source.slice(0, 200), user_hash: a.userId ? hashValue('user', a.userId) : null, message, stack: trimStack(a.error) });
    if (sev === 'error') await db.from('app_events').insert({ user_id: a.userId ?? null, event: 'error', meta: { source: a.source.slice(0, 80) } });
  } catch { /* logging must never break a request */ }
}
