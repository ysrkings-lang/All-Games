import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { enforceRateLimit } from '@/server/rate-limit';
import { hashValue, ipFromHeaders } from './hash.server';
import { startSession, supabaseStore } from './session.server';

const db = async (): Promise<any> => (await import('@/integrations/supabase/client.server')).supabaseAdmin as any;
/** Called once per browser session after sign-in. The browser sends only a random session id and a device fingerprint string; both are hashed here. */
export const trackSessionStart = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ sessionId: z.string().uuid(), fingerprint: z.string().min(4).max(300) }).parse(v))
  .handler(async ({ context, data }) => {
    enforceRateLimit('track-start', context.userId, 6, 60_000);
    try {
      const ip = ipFromHeaders(getRequest().headers);
      const r = await startSession(supabaseStore(await db()), { userId: context.userId, sessionId: data.sessionId, ipHash: hashValue('ip', ip || 'unknown'), deviceHash: hashValue('device', data.fingerprint) });
      return { ok: true, created: r.created };
    } catch { return { ok: false, created: false }; } // tracking never breaks the page (also when migration 0037 is missing)
  });
export const trackSessionPing = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ sessionId: z.string().uuid() }).parse(v))
  .handler(async ({ context, data }) => {
    enforceRateLimit('track-ping', context.userId, 6, 60_000);
    try { await (await db()).from('app_sessions').update({ last_seen_at: new Date().toISOString() }).eq('id', data.sessionId).eq('user_id', context.userId).is('ended_at', null); } catch { /* ignore */ }
    return { ok: true };
  });
