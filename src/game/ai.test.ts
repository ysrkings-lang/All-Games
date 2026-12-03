import { describe, expect, it } from 'vitest';
import type { Card } from './engine';
import { evaluateHand } from './engine';
import { aiTurn, analyzeHand, chooseDiscard, chooseDraw, findDeclaration, profileForSeat, shouldDrop } from './ai';
import { deal } from './table';
import { createMatch, nextDeal, settleMatch, playerView, RESULT_SECONDS } from './match';
import { advanceTimedTurn, applyAction } from './actions';
import { dealPlan } from './deal-plan';
const c = (r: number, s: Card['suit'], i: string | number): Card => ({ id: `${s}${r}-${i}`, rank: r, suit: s });
const balanced = { level: 'intermediate', style: 'balanced' } as const;

describe('distribution', () => {
  for (const n of [2, 3, 4, 5, 6]) it(`deals exactly 13 unique cards to each of ${n} players`, () => {
    const t = deal(Array.from({ length: n }, (_, i) => `P${i}`));
    expect(t.players.every((p) => p.hand.length === 13)).toBe(true);
    const all = [...t.players.flatMap((p) => p.hand), ...t.deck, ...t.discard, t.wild];
    expect(new Set(all.map((x) => x.id)).size).toBe(106);
    expect(t.wild.rank).toBeGreaterThan(0);
    expect(dealPlan(t.players.map((p) => p.hand.length)).length).toBe(13 * n);
  });
  it('animation plan skips eliminated seats', () => { expect(dealPlan([13, 0, 13]).filter((s) => s.seat === 1)).toHaveLength(0); });
  it('player view hides other hands and the deck', () => {
    const v = playerView(createMatch(['A', 'B', 'C'], 1), 0);
    expect(v.table.deck).toHaveLength(0);
    expect(v.table.players[1]!.hand.every((x) => x.id.startsWith('hidden'))).toBe(true);
  });
});

describe('AI analysis and decisions', () => {
  const hand = [c(3, 'H', 0), c(4, 'H', 0), c(5, 'H', 0), c(7, 'S', 0), c(7, 'D', 0), c(7, 'C', 0), c(13, 'S', 1), c(9, 'D', 1), c(2, 'C', 1), c(11, 'H', 1), c(6, 'S', 1), c(12, 'D', 1), c(1, 'C', 1)];
  it('finds pure sequences and sets', () => { const a = analyzeHand(hand, 10); expect(a.pure).toBe(1); expect(a.sets).toBe(1); expect(a.loose).toHaveLength(7); });
  it('takes a joker from the open deck', () => { expect(chooseDraw(hand, c(0, 'J', 'x'), 10, balanced)).toBe('discard'); });
  it('takes an open card that extends a sequence', () => { expect(chooseDraw(hand, c(6, 'H', 9), 10, balanced)).toBe('discard'); });
  it('discards a high unconnected card, never a meld card', () => {
    const d = chooseDiscard(hand, 10, { level: 'beginner', style: 'balanced' });
    expect([10, 1, 11, 12, 13].includes(d.rank === 1 ? 1 : d.rank) || d.rank >= 9).toBe(true);
    expect(['H3-0', 'H4-0', 'H5-0', 'S7-0', 'D7-0', 'C7-0']).not.toContain(d.id);
  });
  it('drops a hopeless opening hand by rule, keeps a hand with a pure sequence', () => {
    const weak = [c(1,'S',0),c(4,'H',0),c(7,'D',0),c(10,'C',0),c(13,'S',0),c(3,'D',0),c(6,'C',0),c(9,'H',0),c(12,'D',0),c(2,'C',0),c(5,'S',0),c(8,'H',0),c(11,'C',0)];
    expect(shouldDrop(weak, 99, { level: 'advanced', style: 'conservative' }, false)).toBe(true);
    expect(shouldDrop(hand, 10, { level: 'advanced', style: 'conservative' }, false)).toBe(false);
  });
  it('declares only valid hands', () => {
    const win = [c(1,'H',0),c(2,'H',0),c(3,'H',0),c(4,'S',0),c(5,'S',0),c(6,'S',0),c(9,'D',0),c(9,'H',0),c(9,'S',0),c(11,'C',0),c(12,'C',0),c(13,'C',0),c(10,'C',0),c(5,'D',3)];
    const d = findDeclaration(win, 7)!; expect(d).not.toBeNull(); expect(evaluateHand(d.groups, 7).valid).toBe(true);
    expect(findDeclaration(hand.concat(c(9, 'S', 5)), 10)).toBeNull();
  });
  it('profiles differ per seat and AI moves follow the rules', () => {
    expect(profileForSeat(1)).not.toEqual(profileForSeat(2));
    let t = deal(['Me', 'AI']); t.players[1]!.bot = true; t.turn = 1;
    const before = t.players.map((p) => p.hand.map((x) => x.id).join());
    t = aiTurn(t);
    expect(t.players[0]!.hand.map((x) => x.id).join()).toBe(before[0]); // never touches other hands
    expect(t.turn === 0 || t.phase === 'over').toBe(true);
  });
});

describe('10-second transition', () => {
  const finished = () => { const m = createMatch(['A', 'B'], 101); m.table.phase = 'over'; m.table.winner = 'p0'; return settleMatch(m); };
  it('waits 10 seconds then prepares the next pool deal', () => {
    const n = finished(); expect(RESULT_SECONDS).toBe(10);
    expect((n.nextDealAt ?? 0) - Date.now()).toBeGreaterThan(9000);
    expect(advanceTimedTurn(n, (n.nextDealAt ?? 0) - 1)).toBe(n);
    expect(advanceTimedTurn(n, n.nextDealAt ?? 0).round).toBe(2);
  });
  it('a player can leave before the next game', () => {
    const n = finished(); n.table.players[1]!.bot = false; const left = applyAction(n, 1, { type: 'forfeit' });
    expect(left.left).toContain('p1'); expect(() => nextDeal(left)).toThrow();
  });
  it('hand-to-hand never continues automatically', () => {
    const m = createMatch(['A', 'B'], 1); m.table.phase = 'over'; m.table.winner = 'p0'; const n = settleMatch(m);
    expect(advanceTimedTurn(n, (n.nextDealAt ?? 0) + 1)).toBe(n);
  });
});
