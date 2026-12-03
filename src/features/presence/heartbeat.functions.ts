import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { enforceRateLimit } from '@/server/rate-limit';

/** The browser pings this every 5 seconds while the player is in a Rummy room, at a Teen Patti table or on the Aviator page.
 *  The server keeps one row per player and game (migration 0041); "offline" is no ping for 10 seconds. A missing table is not an error for the page. */
export const gameHeartbeat = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => z.object({ game: z.enum(['rummy', 'teenpatti', 'aviator']), ref: z.string().max(64).nullable().optional() }).parse(v))
  .handler(async ({ context, data }): Promise<{ ok: boolean }> => {
    enforceRateLimit('game-heartbeat', context.userId, 40, 60_000);
    const db = (await import('@/integrations/supabase/client.server')).supabaseAdmin as unknown as { from: (t: string) => { upsert: (v: unknown, o: unknown) => Promise<{ error: unknown }> } };
    const r = await db.from('player_heartbeats').upsert({ user_id: context.userId, game: data.game, ref: data.ref ?? null, last_heartbeat: new Date().toISOString() }, { onConflict: 'user_id,game' });
    return { ok: !r.error };
  });
