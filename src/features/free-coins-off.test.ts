import { describe, expect, it } from 'vitest';
import { DAILY_REWARD_ENABLED, TOPUP_ENABLED, requireDailyRewardEnabled, requireTopUpEnabled } from '@/game/social-policy';
import { WELCOME_CREDIT } from '@/game/coin-policy';
import { refillState } from './wallet-refill.server';

// Owner decision (2 Dec 2026): the ONLY free coins are the 100 welcome coins. The 20-coin daily reward and the free top-up to 100 are switched off.
const fakeAdmin = (coins = 50) => ({
  from: (t: string) => ({
    select: () => ({
      eq: () => ({ maybeSingle: async () => ({ data: t === 'wallets' ? { coins, locked_paid_coins: 0 } : null }) }),
      in: async () => ({ data: [] }),
    }),
  }),
});

describe('free coins other than the welcome are switched off', () => {
  it('is off, and the guard refuses with a clear message', () => {
    expect(DAILY_REWARD_ENABLED).toBe(false);
    expect(() => requireDailyRewardEnabled()).toThrow('The daily reward is switched off.');
  });
  it('the guard passes when switched on (so it can be turned on again)', () => expect(() => requireDailyRewardEnabled(true)).not.toThrow());
  it('the free top-up is off too, and its guard refuses with a clear message', () => {
    expect(TOPUP_ENABLED).toBe(false);
    expect(() => requireTopUpEnabled()).toThrow('The free top-up is switched off.');
    expect(() => requireTopUpEnabled(true)).not.toThrow();
  });
  it('the refill state offers neither the daily reward nor the top-up (even to a player with 50 coins)', async () => {
    const s = await refillState(fakeAdmin(50), 'u1');
    expect(s.canClaimDaily).toBe(false); expect(s.dailyReward).toBe(0);
    expect(s.canTopUp).toBe(false); expect(s.topUpAmount).toBe(0);
  });
  it('a new player still gets the welcome coins', () => expect(WELCOME_CREDIT).toBe(100));
});
