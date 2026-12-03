import { describe, expect, it } from 'vitest';
import { COINS_PER_RUPEE, MAX_RECHARGE, MIN_RECHARGE, RECHARGE_AMOUNTS, coinsForRupees, isValidRechargeRupees, parseRupees, rechargeLimitsText, rechargeQuote } from './recharge-policy';
import { TABLE_LEVELS } from '@/game/coin-policy';

describe('recharge rule', () => {
  it('is 1 rupee = 2 coins', () => expect(COINS_PER_RUPEE).toBe(2));
  it('has these quick plans: the new small ones, every old one, and 300, 400, 2000, 4000, 5000', () => expect([...RECHARGE_AMOUNTS]).toEqual([5, 10, 20, 50, 100, 200, 300, 400, 500, 1000, 2000, 3000, 4000, 5000, 10000, 20000, 50000]));
  it('keeps every old plan and adds only new ones (sorted, no duplicates)', () => {
    for (const a of [200, 500, 1000, 3000, 10000, 20000, 50000]) expect(RECHARGE_AMOUNTS).toContain(a as never);
    const l = [...RECHARGE_AMOUNTS]; expect(l).toEqual([...l].sort((x, y) => x - y)); expect(new Set(l).size).toBe(l.length);
  });
  it('smallest is 5 and largest is 50,000', () => { expect(MIN_RECHARGE).toBe(5); expect(MAX_RECHARGE).toBe(50_000); });
  it('gives the right coins for every quick plan', () => {
    expect(RECHARGE_AMOUNTS.map(coinsForRupees)).toEqual([10, 20, 40, 100, 200, 400, 600, 800, 1000, 2000, 4000, 6000, 8000, 10000, 20000, 40000, 100000]);
  });
  it('every plan buys at least one game at the smallest table', () => {
    for (const a of RECHARGE_AMOUNTS) expect(coinsForRupees(a)).toBeGreaterThanOrEqual(TABLE_LEVELS[0]);
  });
  it('accepts any whole amount from 5 to 50,000, not only the quick ones', () => {
    for (const ok of [5, 6, 75, 200, 1234, 49_999, 50_000]) expect(isValidRechargeRupees(ok)).toBe(true);
  });
  it('refuses anything outside the limits or not a whole rupee', () => {
    for (const bad of [0, 1, 4, 50_001, 100_000, -5, 7.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(isValidRechargeRupees(bad)).toBe(false);
  });
  it('works out paise and coins for a manual amount', () => {
    expect(rechargeQuote(75)).toEqual({ rupees: 75, paise: 7_500, coins: 150 });
    expect(rechargeQuote(5)).toEqual({ rupees: 5, paise: 500, coins: 10 });
    expect(rechargeQuote(50_000)).toEqual({ rupees: 50_000, paise: 5_000_000, coins: 100_000 });
  });
  it('throws a clear message for a bad amount', () => {
    expect(() => rechargeQuote(4)).toThrow('Enter a whole amount from ₹5 to ₹50,000.');
    expect(rechargeLimitsText()).toBe('Enter a whole amount from ₹5 to ₹50,000.');
  });
  it('reads what a player types', () => {
    expect(parseRupees('1500')).toBe(1500);
    expect(parseRupees(' 1,500 ')).toBe(1500);
    for (const bad of ['', 'abc', '12.5', '-200', '1e3', '99999999']) expect(parseRupees(bad)).toBeNull();
  });
});
