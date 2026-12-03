// Server only. The two free refills of the ONE wallet (migration 0032): the shared daily reward (20 coins a day) and the free top-up TO 100 (once a day,
// only below 100). Both are unique ledger references per UTC day: 'daily:<uid>:<yyyy-mm-dd>' and 'topup:<uid>:<yyyy-mm-dd>'.
import { DAILY_REWARD, TOPUP_TO, topupAmount } from '@/game/coin-policy';
import { DAILY_REWARD_ENABLED, TOPUP_ENABLED } from '@/game/social-policy';

export const utcDay = (d: Date = new Date()) => d.toISOString().slice(0, 10);
export const dailyRef = (uid: string, d: Date = new Date()) => `daily:${uid}:${utcDay(d)}`;
export const topupRef = (uid: string, d: Date = new Date()) => `topup:${uid}:${utcDay(d)}`;
export const nextUtcMidnight = (d: Date = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();

export interface RefillState { balance: number; locked: number; dailyReward: number; canClaimDaily: boolean; canTopUp: boolean; topUpAmount: number; topUpTo: number; nextClaimAt: string }
export async function refillState(admin: any, userId: string, now: Date = new Date()): Promise<RefillState> {
  const [w, ledger] = await Promise.all([
    admin.from('wallets').select('coins,locked_paid_coins').eq('user_id', userId).maybeSingle(),
    admin.from('coin_ledger').select('reference').in('reference', [dailyRef(userId, now), topupRef(userId, now)]),
  ]);
  const refs = new Set(((ledger.data ?? []) as { reference: string }[]).map((r) => r.reference));
  const balance = Number(w.data?.coins ?? 0);
  const add = topupAmount(balance);
  return { balance, locked: Number(w.data?.locked_paid_coins ?? 0), dailyReward: DAILY_REWARD_ENABLED ? DAILY_REWARD : 0, canClaimDaily: DAILY_REWARD_ENABLED && !refs.has(dailyRef(userId, now)), canTopUp: TOPUP_ENABLED && add > 0 && !refs.has(topupRef(userId, now)), topUpAmount: TOPUP_ENABLED ? add : 0, topUpTo: TOPUP_TO, nextClaimAt: nextUtcMidnight(now) };
}
