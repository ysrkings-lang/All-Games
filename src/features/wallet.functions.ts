import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { enforceRateLimit } from '@/server/rate-limit';
import { refillState } from '@/features/wallet-refill.server';
import { requireDailyRewardEnabled, requireTopUpEnabled } from '@/game/social-policy';

// The ONE wallet's free refills (migration 0032): the shared daily reward and the free top-up to 100. Used by the hub and every game.
const admin = async (): Promise<any> => (await import('@/integrations/supabase/client.server')).supabaseAdmin as any;

export const getRefillState = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => refillState(await admin(), context.userId));

export const claimSharedDaily = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  requireDailyRewardEnabled();
  enforceRateLimit('daily', context.userId, 5, 60_000);
  const r = await (await admin()).rpc('claim_daily_reward', { uid: context.userId });
  if (r.error) throw new Error(r.error.message);
  return r.data as { reward: number; balance: number };
});

export const claimTopUp = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  requireTopUpEnabled();
  enforceRateLimit('topup', context.userId, 5, 60_000);
  const r = await (await admin()).rpc('claim_empty_topup', { uid: context.userId });
  if (r.error) throw new Error(r.error.message);
  return r.data as { topup: number; balance: number };
});
