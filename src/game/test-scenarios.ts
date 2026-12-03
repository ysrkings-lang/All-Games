// Test-only setups for the practice table (used by the browser tests through ?scenario=..., and only in the development server).
import type { Card } from './engine';
import type { Table } from './table';

/**
 * Computer player 1 starts with a winning 13-card hand and the first turn, so it declares as soon as it has drawn:
 * pure sequence A-2-3 spades, pure sequence 4-5-6 hearts, a set of four 7s, and the sequence 8-9-10 of clubs.
 * The wild joker is fixed to a king so none of these cards is a joker. The computer's declare search only works when the card it draws is a joker,
 * so the top of the closed deck AND the open card are kings (jokers): whichever it draws, it can declare.
 */
export function rigAiDeclare(t: Table): Table {
  const mk = (rank: number, suit: Card['suit'], i: number): Card => ({ id: `rig-${rank}${suit}-${i}`, rank, suit });
  const spec: Array<[number, Card['suit']]> = [[1, 'S'], [2, 'S'], [3, 'S'], [4, 'H'], [5, 'H'], [6, 'H'], [7, 'D'], [7, 'C'], [7, 'S'], [7, 'H'], [8, 'C'], [9, 'C'], [10, 'C']];
  const wild: Card = { id: 'rig-wild', rank: 13, suit: 'D' };
  return {
    ...t, wild, wildRank: 13, turn: 1, phase: 'draw',
    deck: [{ id: 'rig-joker-deck', rank: 13, suit: 'S' }, ...t.deck],
    discard: [{ id: 'rig-joker-open', rank: 13, suit: 'H' }],
    players: t.players.map((p, i) => (i === 1 ? { ...p, bot: true, hand: spec.map(([r, s], n) => mk(r, s, n)) } : p)),
  };
}

/** Dev-only: leave only a few cards in the closed deck (the rest go under the open pile, nothing is lost) so the reshuffle shows after a few draws. */
export function rigLowDeck(t: Table, keep = 3): Table {
  const moved = t.deck.slice(keep);
  return { ...t, deck: t.deck.slice(0, keep), discard: [...moved, ...t.discard] };
}
