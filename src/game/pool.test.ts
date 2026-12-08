import { describe, it, expect } from 'vitest';
import { createMatch, settleMatch, nextDeal, matchOver, matchWinners, type Match } from './match';
import { drop } from './table';
import { SEAT_NAMES, seatNames } from './names';
function lose(m: Match, winner: string, scores: Record<string, number>): Match {
  m.table.phase = 'over'; m.table.winner = winner;
  m.table.players = m.table.players.map(p => ({ ...p, score: scores[p.id] ?? 0 }));
  return settleMatch(m);
}
describe('pool rummy', () => {
  it('Pool 101 first drop costs 20 and middle drop 40', () => {
    const m = createMatch(['A', 'B', 'C', 'D'], 101);
    const t = drop(m.table, m.table.players[m.table.turn]!.id);
    expect(t.players.find(p => p.dropped)?.score).toBe(20);
    const m2 = createMatch(['A', 'B'], 101); m2.table.turn = 0; const id = m2.table.players[0]!.id;
    m2.table.players[0]!.drawn = true;
    expect(drop(m2.table, id).players[0]!.score).toBe(40);
  });
  it('Pool 201 first drop costs 25 and middle drop 50', () => {
    const m = createMatch(['A', 'B'], 201); m.table.turn = 0; const id = m.table.players[0]!.id;
    expect(drop(m.table, id).players[0]!.score).toBe(25);
    m.table.players[0]!.drawn = true;
    expect(drop(m.table, id).players[0]!.score).toBe(50);
  });
  it('scores accumulate, a deal is capped at 80, and reaching 101 eliminates', () => {
    let m = lose(createMatch(['A', 'B', 'C'], 101), 'p0', { p1: 60, p2: 120 });
    expect(m.totals).toEqual({ p0: 0, p1: 60, p2: 80 });
    expect(matchOver(m)).toBe(false);
    m = lose(nextDeal(m), 'p0', { p1: 10, p2: 30 });
    expect(m.totals['p2']).toBe(110);
    const n = nextDeal(m);
    expect(n.table.players[2]!.eliminated).toBe(true);
    expect(n.table.players[2]!.hand).toHaveLength(0);
  });
  it('last player below the limit wins', () => {
    const m = lose(createMatch(['A', 'B'], 101), 'p0', { p1: 80 });
    const done = lose(nextDeal(m), 'p0', { p1: 30 });
    expect(matchOver(done)).toBe(true);
    expect(matchWinners(done)).toEqual(['p0']);
    expect(() => nextDeal(done)).toThrow();
  });
  it('Pool 201 survives a score of 160', () => {
    const m = lose(nextDeal(lose(createMatch(['A', 'B'], 201), 'p0', { p1: 80 })), 'p0', { p1: 80 });
    expect(m.totals['p1']).toBe(160); expect(matchOver(m)).toBe(false);
  });
});
describe('seat names', () => {
  it('there are 50 computer names, all different, none containing bot/ai/computer', () => {
    expect(SEAT_NAMES.length).toBe(50); expect(new Set(SEAT_NAMES).size).toBe(50);
    expect(SEAT_NAMES.join(' ')).not.toMatch(/bot|ai|computer/i);
  });
  it('are distinct, real names and never say bot', () => {
    const n = seatNames(5, ['Ravi']);
    expect(new Set(n).size).toBe(5);
    expect(n).not.toContain('Ravi');
    expect(n.join(' ')).not.toMatch(/bot|ai|computer/i);
  });
});
