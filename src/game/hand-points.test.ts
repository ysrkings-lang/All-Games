import { describe, expect, it } from 'vitest';
import { autoGroup, createDeck, handPoints, shuffle, type Card } from './engine';

const c = (rank: number, suit: Card['suit'], i = 0): Card => ({ id: `${rank}${suit}${i}`, rank, suit });
const WILD = 13; // kings are jokers in these tests

describe('live points while arranging', () => {
  it('a valid declaration costs 0', () => {
    const groups = [[c(1, 'S'), c(2, 'S'), c(3, 'S')], [c(4, 'H'), c(5, 'H'), c(6, 'H')], [c(7, 'D'), c(7, 'C'), c(7, 'S'), c(7, 'H')], [c(8, 'C'), c(9, 'C'), c(10, 'C')]];
    expect(handPoints(groups, WILD)).toBe(0);
  });
  it('is never more than 80, however bad the hand', () => {
    const singles = [c(1, 'S'), c(13, 'H'), c(12, 'D'), c(11, 'C'), c(10, 'S'), c(9, 'H'), c(8, 'D'), c(7, 'C'), c(6, 'S'), c(5, 'H'), c(4, 'D'), c(3, 'C'), c(2, 'S')].map((x) => [x]);
    expect(handPoints(singles, 5)).toBe(80);
  });
  it('a pure sequence and a second sequence lower the cost; the rest is counted as it stands', () => {
    const loose = [[c(1, 'S')], [c(2, 'S')], [c(3, 'S')], [c(4, 'H')], [c(5, 'H')], [c(6, 'H')], [c(9, 'D')], [c(10, 'D')], [c(11, 'D')], [c(2, 'C')], [c(3, 'C')], [c(4, 'C')], [c(12, 'C')]];
    const arranged = [[c(1, 'S'), c(2, 'S'), c(3, 'S')], [c(4, 'H'), c(5, 'H'), c(6, 'H')], [c(9, 'D'), c(10, 'D'), c(11, 'D')], [c(2, 'C'), c(3, 'C'), c(4, 'C')], [c(12, 'C')]];
    expect(handPoints(arranged, WILD)).toBeLessThan(handPoints(loose, WILD));
    expect(handPoints(arranged, WILD)).toBe(10); // only the loose queen (10 points)
  });
  it('arranging with the automatic grouping never costs more than leaving every card on its own (200 random hands)', () => {
    for (let i = 0; i < 200; i++) {
      const deck = shuffle(createDeck());
      const hand = deck.slice(0, 13);
      const wild = deck[13]!.rank || 7;
      const alone = hand.map((x) => [x]);
      expect(handPoints(autoGroup(hand, wild), wild)).toBeLessThanOrEqual(handPoints(alone, wild));
    }
  });
});
