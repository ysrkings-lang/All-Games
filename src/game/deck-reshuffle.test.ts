import { describe, expect, it } from 'vitest';
import { createDeck } from './engine';
import { deal, discard, draw } from './table';

describe('the closed deck running out (6 players, 106 cards)', () => {
  it('is rebuilt from the open pile, keeps the top open card, loses no card and never hands out a missing one', () => {
    expect(createDeck().length).toBe(106);
    let t = deal(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(t.reshuffles ?? 0).toBe(0);
    let rounds = 0;
    while ((t.reshuffles ?? 0) === 0 && rounds++ < 500) {
      const p = t.players[t.turn]!;
      t = draw(t, p.id, 'deck');
      expect(p.hand.every(Boolean)).toBe(true);
      t = discard(t, p.id, t.players[(t.turn)]!.hand[t.players[t.turn]!.hand.length - 1]!.id);
    }
    expect(t.reshuffles).toBe(1);
    const all = [...t.deck, ...t.discard, t.wild, ...t.players.flatMap((p) => p.hand)];
    expect(all.length).toBe(106);                                  // nothing lost, nothing doubled
    expect(new Set(all.map((c) => c.id)).size).toBe(106);
    expect(t.discard.length).toBe(2);                              // the kept top card plus the card just discarded after the draw
    expect(all.every((c) => c && typeof c.rank === 'number')).toBe(true);
  });
});
