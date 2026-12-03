import { describe, expect, it } from 'vitest';
import type { Card } from './engine';
import type { Table, Player } from './table';
import { diffMoves } from './card-moves';

const card = (id: string, rank = 5, suit: Card['suit'] = 'S'): Card => ({ id, rank, suit });
const hidden = (i: number, n: number): Card => ({ id: `hidden-${i}-${n}`, rank: 0, suit: 'J' });
const player = (i: number, hand: Card[], bot = false): Player => ({ id: `p${i}`, name: `P${i}`, bot, hand, drawn: false, dropped: false });
const table = (over: Partial<Table> = {}): Table => ({
  players: [player(0, [card('a'), card('b')]), player(1, [hidden(1, 0), hidden(1, 1)], true), player(2, [hidden(2, 0), hidden(2, 1)], true)],
  deck: [], discard: [card('top', 9, 'H')], wild: card('w'), wildRank: 7, turn: 0, phase: 'draw', lastActionId: 4, ...over,
});
const withHand = (t: Table, seat: number, hand: Card[]): Table => ({ ...t, players: t.players.map((p, i) => (i === seat ? { ...p, hand } : p)) });

describe('diffMoves: which cards moved between two server-confirmed snapshots', () => {
  it('my closed-deck pick: the new card id is mine, nothing else is revealed', () => {
    const prev = table();
    const next = { ...withHand(prev, 0, [card('a'), card('b'), card('new', 12, 'D')]), phase: 'discard' as const, lastActionId: 5 };
    expect(diffMoves(prev, next, 0)).toEqual([{ kind: 'pick', seat: 0, from: 'deck', cardId: 'new' }]);
  });
  it('my open-deck pick: the public card flies from the open pile', () => {
    const prev = table();
    const next = { ...withHand(prev, 0, [card('a'), card('b'), card('top', 9, 'H')]), discard: [], phase: 'discard' as const, lastActionId: 5 };
    expect(diffMoves(prev, next, 0)).toEqual([{ kind: 'pick', seat: 0, from: 'discard', card: card('top', 9, 'H'), cardId: 'top' }]);
  });
  it('my discard: the card now on top of the open pile', () => {
    const prev = { ...withHand(table(), 0, [card('a'), card('b'), card('c')]), phase: 'discard' as const };
    const next = { ...withHand(prev, 0, [card('a'), card('b')]), discard: [card('top', 9, 'H'), card('c')], turn: 1, phase: 'draw' as const, lastActionId: 5 };
    expect(diffMoves(prev, next, 0)).toEqual([{ kind: 'discard', seat: 0, card: card('c') }]);
  });
  it('an opponent\'s closed-deck pick never carries a card: only "a card back went to that seat"', () => {
    const prev = { ...table(), turn: 1 };
    const next = { ...withHand(prev, 1, [hidden(1, 0), hidden(1, 1), hidden(1, 2)]), phase: 'discard' as const, lastActionId: 5 };
    const moves = diffMoves(prev, next, 0);
    expect(moves).toEqual([{ kind: 'pick', seat: 1, from: 'deck' }]);
    expect(JSON.stringify(moves)).not.toMatch(/hidden|cardId|"card"/);
  });
  it('a computer seat\'s closed-deck pick + discard in one step: back card to the seat, then a public card to the open pile', () => {
    const prev = { ...table(), turn: 1 };
    const next = { ...prev, discard: [card('top', 9, 'H'), card('thrown', 3, 'C')], turn: 2, lastActionId: 6 };
    expect(diffMoves(prev, next, 0)).toEqual([{ kind: 'pick', seat: 1, from: 'deck' }, { kind: 'discard', seat: 1, card: card('thrown', 3, 'C') }]);
  });
  it('a computer seat\'s open-deck pick + discard in one step (same pile size, new top)', () => {
    const prev = { ...table(), turn: 2 };
    const next = { ...prev, discard: [card('thrown', 3, 'C')], turn: 0, lastActionId: 6 };
    expect(diffMoves(prev, next, 0)).toEqual([{ kind: 'pick', seat: 2, from: 'discard', card: card('top', 9, 'H'), cardId: 'top' }, { kind: 'discard', seat: 2, card: card('thrown', 3, 'C') }]);
  });
  it('no animation for: the same snapshot, a new deal, a reload (no history), or more missed moves than a bot can make', () => {
    const t = table();
    expect(diffMoves(t, t, 0)).toEqual([]);
    expect(diffMoves(table({ lastActionId: 9 }), table({ lastActionId: 0 }), 0)).toEqual([]); // new deal resets the counter
    const far = { ...withHand(t, 0, [card('a'), card('b'), card('z')]), lastActionId: 4 + 3 };
    expect(diffMoves(t, far, 0)).toEqual([]);
    expect(diffMoves(t, { ...t, players: t.players.slice(0, 2), lastActionId: 5 }, 0)).toEqual([]);
  });
});
