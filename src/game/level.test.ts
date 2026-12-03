import { describe, expect, it } from 'vitest';
import { GAMES_PER_LEVEL, MAX_LEVEL, levelFor } from './level';

describe('player level shown on the avatar', () => {
  it('starts at 1 and goes up by 1 for every 5 games', () => {
    expect(GAMES_PER_LEVEL).toBe(5);
    expect(levelFor(0)).toBe(1); expect(levelFor(4)).toBe(1); expect(levelFor(5)).toBe(2); expect(levelFor(9)).toBe(2); expect(levelFor(10)).toBe(3);
    expect(levelFor(170)).toBe(35);
  });
  it('never goes above 99 and ignores nonsense', () => {
    expect(MAX_LEVEL).toBe(99);
    expect(levelFor(10_000)).toBe(99);
    expect(levelFor(-3)).toBe(1); expect(levelFor(Number.NaN)).toBe(1); expect(levelFor(7.9)).toBe(2);
  });
});
