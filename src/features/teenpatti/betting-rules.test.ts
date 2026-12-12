import { describe, expect, it } from 'vitest';
import { calculateRequiredBet } from './engine';
import { canSit, tierNumbers, TP_TIERS } from './tiers';

describe('betting rules', () => {
  const chaalLimit = 320;
  it('blind pays the stake, blind 2x pays double', () => {
    expect(calculateRequiredBet({ currentStake: 10, isSeen: false, isRaise: false, chaalLimit }).betAmount).toBe(10);
    expect(calculateRequiredBet({ currentStake: 10, isSeen: false, isRaise: true, chaalLimit }).betAmount).toBe(20);
  });
  it('a seen player pays double: chaal 2x stake, chaal 2x raise 4x stake', () => {
    expect(calculateRequiredBet({ currentStake: 10, isSeen: true, isRaise: false, chaalLimit }).betAmount).toBe(20);
    expect(calculateRequiredBet({ currentStake: 10, isSeen: true, isRaise: true, chaalLimit }).betAmount).toBe(40);
  });
  it('a bet never goes above the chaal limit', () => {
    expect(calculateRequiredBet({ currentStake: 1000, isSeen: true, isRaise: true, chaalLimit }).betAmount).toBeLessThanOrEqual(chaalLimit);
  });
  it('a bet is never negative or zero for a normal stake', () => {
    for (const t of TP_TIERS) {
      const { boot, chaalLimit: cl } = tierNumbers(t.entry);
      for (const seen of [false, true]) for (const raise of [false, true]) expect(calculateRequiredBet({ currentStake: boot, isSeen: seen, isRaise: raise, chaalLimit: cl }).betAmount).toBeGreaterThan(0);
    }
  });
  it('join is blocked below the table entry (min requirement)', () => {
    for (const t of TP_TIERS) { expect(canSit(t.entry - 1, t.entry)).toBe(false); expect(canSit(t.entry, t.entry)).toBe(true); }
  });
  it('pot limit is 256 boots on every table', () => {
    for (const t of TP_TIERS) expect(tierNumbers(t.entry).potLimit).toBe((t.entry / 10) * 256);
  });
});
