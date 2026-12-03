import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
afterEach(() => { vi.restoreAllMocks(); });
import { advanceTimedTurn, applyAction } from './actions';
import { createMatch, matchOver, matchWinners, type Match, type Mode } from './match';
import { simulateToEnd } from './tournament-sim';
import { MISSED_TURNS_BEFORE_FORFEIT } from './tournament';

const allBots = (m: Match): Match => ({ ...m, table: { ...m.table, players: m.table.players.map((p) => ({ ...p, bot: true })) } });

describe('a table of computers is played to the end instantly', () => {
  for (const [players, mode] of [[2, 1], [4, 1], [6, 1], [2, 101], [4, 2], [2, 300]] as Array<[number, Mode]>) {
    it(`${players} computers, mode ${mode}: one winner, match over`, () => {
      const names = Array.from({ length: players }, (_, i) => `P${i}`);
      const done = simulateToEnd(allBots(createMatch(names, mode, 30)));
      expect(matchOver(done)).toBe(true);
      expect(matchWinners(done).length).toBeGreaterThanOrEqual(1);
    });
  }
  it('a person who left is not waited for: the computers finish the match', () => {
    const m = createMatch(['Human', 'Bot1', 'Bot2'], 1, 30);
    const tableWithBots = { ...m, table: { ...m.table, players: m.table.players.map((p, i) => ({ ...p, bot: i > 0 })) } };
    const left = applyAction({ ...tableWithBots, table: { ...tableWithBots.table, turn: 0, phase: 'draw' as const } }, 0, { type: 'forfeit' });
    const done = simulateToEnd(left);
    expect(matchOver(done)).toBe(true);
    expect(matchWinners(done)).not.toContain('p0');
  });
});

describe('tournament tables: missed turns', () => {
  // A fixed shuffle for every test in this group: with a random one a computer can (rarely) declare and end the deal before the person's turn comes back,
  // which made "a move by the person resets their count" fail about 1 run in 6. (The shuffle uses crypto.getRandomValues as well as Math.random.)
  beforeEach(() => {
    let seed = 1; const next = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed; };
    vi.spyOn(Math, 'random').mockImplementation(() => next() / 4294967296);
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(((arr: Uint32Array) => { for (let i = 0; i < arr.length; i++) arr[i] = next(); return arr; }) as typeof crypto.getRandomValues);
  });
  const humanVsBot = (): Match => {
    const m = createMatch(['Human', 'Bot'], 1, 30);
    return { ...m, autoForfeit: MISSED_TURNS_BEFORE_FORFEIT, missed: {}, table: { ...m.table, turn: 0, phase: 'draw' as const, players: m.table.players.map((p, i) => ({ ...p, bot: i === 1 })) } };
  };
  it('a person who keeps missing their turn is played for, then is out after 3 misses; the other player wins', () => {
    // A fixed shuffle: with a random one the computer can (rarely) declare and win before the third miss, which made this test flaky.
    // The shuffle uses crypto.getRandomValues (not Math.random), so both are fixed here.
    let seed = 1; const next = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed; };
    vi.spyOn(Math, 'random').mockImplementation(() => next() / 4294967296);
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(((arr: Uint32Array) => { for (let i = 0; i < arr.length; i++) arr[i] = next(); return arr; }) as typeof crypto.getRandomValues);
    let m = humanVsBot();
    let seen = 0;
    for (let i = 0; i < 80 && !matchOver(m); i++) { m = advanceTimedTurn(m, m.deadline + 60_000); seen = Math.max(seen, m.missed?.['p0'] ?? 0); }
    expect(MISSED_TURNS_BEFORE_FORFEIT).toBe(3);
    expect(m.missed?.['p0']).toBe(3);
    expect(m.left).toContain('p0');
    expect(matchOver(m)).toBe(true);
    expect(matchWinners(m)).toEqual(['p1']);
  });
  it('a normal table (no autoForfeit) never throws a person out for missing turns', () => {
    let m: Match = { ...humanVsBot() }; delete (m as { autoForfeit?: number }).autoForfeit;
    for (let i = 0; i < 12; i++) m = advanceTimedTurn(m, m.deadline + 60_000);
    expect(m.left ?? []).not.toContain('p0');
  });
  it('a move by the person resets their count', () => {
    let m = humanVsBot();
    m = advanceTimedTurn(m, m.deadline + 1); // miss 1 (their turn is played for them)
    expect(m.missed?.['p0']).toBe(1);
    for (let i = 0; i < 6 && m.table.turn !== 0; i++) m = advanceTimedTurn(m, m.deadline + 60_000); // the bot plays
    expect(m.table.turn).toBe(0);
    m = applyAction(m, 0, { type: 'draw', from: 'deck' });
    expect(m.missed?.['p0']).toBe(0);
  });
});
