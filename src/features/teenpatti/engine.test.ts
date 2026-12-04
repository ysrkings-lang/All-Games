import { describe, expect, it } from 'vitest';
import { compareHands, evaluateStandardThreeCards, type Card, type Rank, type Suit } from './engine';

// Hand ranking decides who wins the pot at a showdown (game.functions.ts picks the highest compareScore).
const h = (s: string): Card[] => s.split(' ').map((x) => ({ rank: x.slice(0, -1) as Rank, suit: x.slice(-1) as Suit }));

describe('Teen Patti classic hand ranking', () => {
  const ladder = [
    ['Trail', '2S 2H 2D'],
    ['Pure Sequence', '4S 3S 2S'],
    ['Sequence', '4S 3H 2D'],
    ['Color', 'JS 7S 3S'],
    ['Pair', 'AS AH 2D'],
    ['High Card', 'AS KH 9D'],
  ] as const;

  it('categories rank Trail > Pure Sequence > Sequence > Color > Pair > High Card, even the weakest of a higher one beats the strongest of a lower one', () => {
    for (const [cat, cards] of ladder) expect(evaluateStandardThreeCards(h(cards)).category).toBe(cat);
    for (let i = 0; i + 1 < ladder.length; i++) expect(compareHands(h(ladder[i]![1]), h(ladder[i + 1]![1]), 'classic')).toBeGreaterThan(0);
    // the strongest hand of a lower category loses to the weakest of the next one up
    expect(compareHands(h('2S 2H 2D'), h('AS AH KD'), 'classic')).toBeGreaterThan(0);          // lowest trail beats best pair
    expect(compareHands(h('2S 2H 2D'), h('AS KS QS'), 'classic')).toBeGreaterThan(0);          // lowest trail beats best pure sequence
    expect(compareHands(h('4S 3S 2S'), h('AS KH QD'), 'classic')).toBeGreaterThan(0);          // lowest pure sequence beats best sequence
    expect(compareHands(h('4S 3H 2D'), h('AS KS 9S'), 'classic')).toBeGreaterThan(0);          // lowest sequence beats best colour
    expect(compareHands(h('3S 2S 7S'), h('AS AH KD'), 'classic')).toBeGreaterThan(0);          // lowest colour beats best pair
    expect(compareHands(h('2S 2H 3D'), h('AS KH JD'), 'classic')).toBeGreaterThan(0);          // lowest pair beats best high card
  });

  it('inside a category: higher trail, A-K-Q > A-2-3 > K-Q-J, higher pair, then the kicker, then high cards in order; the suit never matters', () => {
    expect(compareHands(h('3S 3H 3D'), h('2S 2H 2D'), 'classic')).toBeGreaterThan(0);
    expect(compareHands(h('AS KH QD'), h('AS 2H 3D'), 'classic')).toBeGreaterThan(0);
    expect(compareHands(h('AS 2H 3D'), h('KS QH JD'), 'classic')).toBeGreaterThan(0);
    expect(compareHands(h('KS QH JD'), h('4S 3H 2D'), 'classic')).toBeGreaterThan(0);
    expect(compareHands(h('KS KH 2D'), h('QS QH AD'), 'classic')).toBeGreaterThan(0);
    expect(compareHands(h('KS KH 9D'), h('KC KD 8D'), 'classic')).toBeGreaterThan(0);
    expect(compareHands(h('AS KH 9D'), h('AC KD 8D'), 'classic')).toBeGreaterThan(0);
    expect(compareHands(h('AS KS 9S'), h('AH KH 9H'), 'classic')).toBe(0);                      // same ranks, different suits: an exact tie
  });
});
