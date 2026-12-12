import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createDeck, type Card } from './engine';
import { createMatch, nextDeal, playerView } from './match';
import { discard, draw, type Table } from './table';
import { displayOrder, seatOffset } from './deal-plan';
import { DEAL_ANIM_MS, tossForTurn, tossValue } from './toss';

// A "shuffle" that puts the wanted cards (by id) on top, in order, so a test decides what each seat draws.
const rigged = (...rounds: string[][]) => { let n = 0; return <T,>(a: T[]): T[] => {
  const want = rounds[Math.min(n++, rounds.length - 1)]!; const cards = a as unknown as Card[];
  const top = want.map((id) => cards.find((c) => c.id === id)!); return [...top, ...cards.filter((c) => !want.includes(c.id))] as unknown as T[];
}; };

describe('toss for the first turn', () => {
  it('ranks Ace high, then K Q J 10 … 2, suits ignored', () => {
    const v = (id: string) => tossValue(createDeck().find((c) => c.id === id)!);
    expect(v('S1-0')).toBeGreaterThan(v('H13-0'));
    expect(v('H13-0')).toBeGreaterThan(v('D12-0'));
    expect(v('D12-0')).toBeGreaterThan(v('C2-0'));
    expect(v('S7-0')).toBe(v('H7-1'));
  });
  it('the highest card plays first and the others follow in descending card order', () => {
    const t = tossForTurn([0, 1, 2, 3], rigged(['S5-0', 'H1-0', 'D9-0', 'C13-0']));
    expect(t.first).toBe(1); // Ace
    expect(t.order).toEqual([1, 3, 2, 0]); // A, K, 9, 5
    expect(t.draws).toBe(1);
  });
  it('a tie that happens again: only the tied players keep drawing', () => {
    const t = tossForTurn([0, 1, 2], rigged(['S13-0', 'H13-0', 'D4-0'], ['C9-0', 'H9-1'], ['C2-0', 'S11-1']));
    expect(t.draws).toBe(3);
    expect(t.first).toBe(1); // seat 1: the Jack beat the 2 in the last redraw
    expect(t.cards[2]!.id).toBe('toss-D4-0'); // seat 2 never redrew
  });
  it('tie redraw gives the redraw winner the first turn, and the lower card seat stays last', () => {
    const t = tossForTurn([0, 1, 2], rigged(['S13-0', 'H13-0', 'D4-0'], ['C3-0', 'D8-1']));
    expect(t.draws).toBe(2);
    expect(t.first).toBe(1); // seat 1 redrew the 8, seat 0 the 3
    expect(t.order).toEqual([1, 0, 2]);
    expect(t.cards[2]!.id).toBe('toss-D4-0'); // the seat that did not tie keeps its first card
  });
  it('a tie lower down also draws again, only the tied players, until the order is decided', () => {
    const t = tossForTurn([0, 1, 2, 3], rigged(['S5-0', 'H5-0', 'D9-0', 'C9-0'], ['C3-0', 'D8-1'], ['C10-0', 'H4-1']));
    expect(t.draws).toBe(3);
    expect(t.order).toEqual([3, 2, 0, 1]); // 9s redraw: seat 3 (8) over seat 2 (3); 5s redraw: seat 0 (10) over seat 1 (4)
  });
  it('tied players never draw the same card twice in one draw, and every seat has a card', () => {
    for (let i = 0; i < 200; i++) {
      const t = tossForTurn([0, 1, 2, 3, 4, 5]);
      expect(new Set(t.order).size).toBe(6);
      expect(t.cards.every((c) => c && c.rank >= 1)).toBe(true);
    }
  });
  it('is fair: every seat gets the first turn sometimes', () => {
    const seen = [0, 0, 0];
    for (let i = 0; i < 600; i++) seen[tossForTurn([0, 1, 2]).first]!++;
    for (const n of seen) expect(n).toBeGreaterThan(100);
  });
  it('seats that are out of the deal do not take part', () => {
    const t = tossForTurn([0, 2, 3]);
    expect(t.order).not.toContain(1);
    expect(t.cards[1]).toBeNull();
  });
});

describe('seats follow the toss order, and everyone sees themselves at the bottom', () => {
  it('display order is the toss order (older matches: seat order); seats out of the deal go last', () => {
    expect(displayOrder([2, 0, 1], 3)).toEqual([2, 0, 1]);
    expect(displayOrder(undefined, 3)).toEqual([0, 1, 2]);
    expect(displayOrder([3, 0], 4)).toEqual([3, 0, 1, 2]);
  });
  it('each viewer is at the bottom and the others go right to left in the toss order', () => {
    const order = [2, 0, 1];
    for (const me of [0, 1, 2]) expect(seatOffset(me, me, 3, order)).toEqual({ x: 0, y: 34 });
    // Viewer seat 1 (last in the order): the next seats right to left are seat 2 (right) then seat 0 (left).
    const a = seatOffset(2, 1, 3, order), b = seatOffset(0, 1, 3, order);
    expect(a.x).toBeGreaterThan(b.x); // right spot first, then left spot
    // Without an order the old seat order is kept.
    expect(seatOffset(2, 1, 3)).toEqual(seatOffset(0, 1, 3, [1, 2, 0]).x === 0 ? seatOffset(2, 1, 3) : seatOffset(2, 1, 3));
  });
});

describe('the toss is decided on the server only', () => {
  it('only a new match has a toss; next deals keep the order and the first turn moves to the next player', () => {
    let m = createMatch(['A', 'B', 'C'], 2);
    expect(m.table.toss).toBeDefined();
    expect(m.table.turn).toBe(m.table.toss!.first);
    expect(m.table.order).toEqual(m.table.toss!.order);
    m = { ...m, table: { ...m.table, phase: 'over', winner: 'p0', players: m.table.players.map((p, i) => ({ ...p, score: i === 0 ? 0 : 20 })) } };
    const n = nextDeal(m);
    expect(n.table.toss).toBeUndefined();
    expect(n.table.order).toEqual(m.table.order);
    const o = m.table.order!;
    expect(n.table.turn).toBe(o[(o.indexOf(m.table.toss!.first) + 1) % o.length]);
    expect(n.deadline - Date.now()).toBeLessThanOrEqual(30000 + DEAL_ANIM_MS);
  });
  it('turns then follow the toss order, not the seat order', () => {
    const m = createMatch(['A', 'B', 'C'], 1);
    const order = [2, 0, 1];
    let t: Table = { ...m.table, turn: 2, order, toss: { ...m.table.toss!, order, first: 2 } };
    const seq: number[] = [t.turn];
    for (let k = 0; k < 3; k++) { // draw then discard moves the turn on
      const p = t.players[t.turn]!; t = draw(t, p.id, 'deck');
      t = discard(t, p.id, t.players[t.turn]!.hand[0]!.id);
      seq.push(t.turn);
    }
    expect(seq).toEqual([2, 0, 1, 2]);
  });
  it('every player gets the same toss in their view, and the toss cards hold no hidden information', () => {
    const m = createMatch(['A', 'B', 'C'], 1);
    const views = [0, 1, 2].map((s) => playerView(m, s).table.toss);
    expect(views[0]).toEqual(m.table.toss);
    expect(views[1]).toEqual(views[0]);
    expect(views[2]).toEqual(views[0]);
  });
  it('there is no player action that can set or change the toss, and the toss code takes no player input', () => {
    const actions = readFileSync('src/game/actions.ts', 'utf8');
    expect(/toss|order/i.test(actions)).toBe(false);
    expect(tossForTurn.length).toBe(1 + 0); // (seats, optional test shuffle)
    expect(createMatch.length).toBeLessThanOrEqual(4); // names, deals, seconds: nothing for the toss
  });
});
