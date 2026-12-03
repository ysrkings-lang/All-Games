import { describe, it, expect } from 'vitest';
import { createMatch as base, matchOver, matchWinners } from './match';
import { applyAction } from './actions';
import { shouldBotDrop, botThinkMs } from './table';
import type { Card } from './engine';
const createMatch = (...a: Parameters<typeof base>) => { const m = base(...a); m.table.players.forEach((p) => { p.bot = false; }); return m; };

describe('leaving mid-match', () => {
  it('in a 2-player game the one who stays wins at once', () => {
    const m = applyAction(createMatch(['A', 'B'], 3), 1, { type: 'forfeit' });
    expect(matchOver(m)).toBe(true);
    expect(matchWinners(m)).toEqual(['p0']);
  });
  it('in a 4-player game the deal continues and the leaver never wins', () => {
    const m = applyAction(createMatch(['A', 'B', 'C', 'D'], 2), 2, { type: 'forfeit' });
    expect(m.table.phase).not.toBe('over');
    expect(m.table.players[2]!.dropped).toBe(true);
    expect(m.left).toEqual(['p2']);
  });
});
describe('computer seats', () => {
  it('wait between 2.5 and 8 seconds before moving', () => {
    const t = createMatch(['A', 'B'], 1).table;
    for (let i = 0; i < 50; i++) { const ms = botThinkMs({ ...t, lastActionId: i }); expect(ms).toBeGreaterThanOrEqual(2500); expect(ms).toBeLessThanOrEqual(8000); }
  });
  it('drop a weak opening hand by rule, never one holding a joker', () => {
    const weak: Card[] = [[1,'S'],[4,'H'],[7,'D'],[10,'C'],[13,'S'],[3,'D'],[6,'C'],[9,'H'],[12,'D'],[2,'C'],[5,'S'],[8,'H'],[11,'C']].map(([r, s], i) => ({ id: `c${i}`, rank: r as number, suit: s as Card['suit'] }));
    expect(shouldBotDrop(weak, 99)).toBe(true);
    expect(shouldBotDrop(weak, 99)).toBe(true);
    expect(shouldBotDrop([...weak.slice(1), { id: 'j', rank: 0, suit: 'J' }], 99)).toBe(false);
  });
});
