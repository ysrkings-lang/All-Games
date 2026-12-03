import { describe, expect, it } from 'vitest';
import { advanceTimedTurn, applyAction } from './actions';
import { HEARTBEAT_MS, OFFLINE_MS, RUMMY_GRACE_MS, isOffline, offlineSeatIds, rummyDisconnectEvents, tpTimeoutDecision } from './liveness';
import { createMatch, matchOver, matchWinners, type Match } from './match';
import { drop } from './table';

// A person (p0, their turn, before drawing) against a computer (p1).
const humanVsBot = (): Match => {
  const m = createMatch(['Human', 'Bot'], 1, 30);
  return { ...m, table: { ...m.table, turn: 0, phase: 'draw' as const, players: m.table.players.map((p, i) => ({ ...p, bot: i === 1 })) } };
};
const OFFLINE = new Set(['p0']);
const NOBODY: ReadonlySet<string> = new Set();

describe('the numbers', () => {
  it('ping every 5 s, offline after 10 s, +45 s grace in Rummy, +30 s in Teen Patti', () => {
    expect(HEARTBEAT_MS).toBe(5_000); expect(OFFLINE_MS).toBe(10_000); expect(RUMMY_GRACE_MS).toBe(45_000);
  });
});

describe('Rummy: offline -> grace -> auto-drop', () => {
  it('a person who is ONLINE and runs out of time is played for, exactly as before (no grace, no drop)', () => {
    const m = humanVsBot();
    const n = advanceTimedTurn(m, m.deadline + 1, { offline: NOBODY });
    expect(n.grace).toBeUndefined(); expect(n.table.players[0]!.dropped).toBe(false); expect(n.missed?.['p0']).toBe(1);
    expect(advanceTimedTurn(m, m.deadline + 1)).toEqual(advanceTimedTurn(m, m.deadline + 1, { offline: NOBODY })); // no option = old behaviour
  });
  it('an offline person whose turn runs out gets +45 s, once; the others see "Reconnecting…"; nothing is played for them', () => {
    const m = humanVsBot(); const t = m.deadline + 1;
    const n = advanceTimedTurn(m, t, { offline: OFFLINE });
    expect(n.grace).toEqual(['p0']); expect(n.reconnecting).toBe('p0'); expect(n.deadline).toBe(t + RUMMY_GRACE_MS);
    expect(n.table).toBe(m.table);                       // no card moved
    expect(n.missed?.['p0']).toBeUndefined();            // the grace itself is not a missed turn
    expect(n.table.players[0]!.dropped).toBe(false);
  });
  it('nothing happens before the turn runs out, even when the person is offline', () => {
    const m = humanVsBot();
    expect(advanceTimedTurn(m, m.deadline - 1, { offline: OFFLINE })).toBe(m);
  });
  it('still offline after the grace: the person is DROPPED (not auto-played), with the normal first-drop points; the other person wins', () => {
    const m = humanVsBot(); const g = advanceTimedTurn(m, m.deadline + 1, { offline: OFFLINE });
    const n = advanceTimedTurn(g, g.deadline + 1, { offline: OFFLINE });
    const p0 = n.table.players[0]!;
    expect(p0.dropped).toBe(true); expect(p0.left).toBeFalsy();
    expect(p0.score).toBe(drop(g.table, 'p0').players[0]!.score);   // the same score as a drop by choice before drawing: the drop rules are unchanged
    expect(n.reconnecting).toBeNull();
    expect(matchOver(n)).toBe(true); expect(matchWinners(n)).toEqual(['p1']);
    expect(n.missed?.['p0']).toBe(1);
  });
  it('after drawing the same auto-drop uses the middle-drop points (the table rule, unchanged)', () => {
    const m0 = humanVsBot(); const m = { ...m0, table: { ...m0.table, phase: 'discard' as const, players: m0.table.players.map((p, i) => (i === 0 ? { ...p, drawn: true } : p)) } };
    const g = advanceTimedTurn(m, m.deadline + 1, { offline: OFFLINE });
    const n = advanceTimedTurn(g, g.deadline + 1, { offline: OFFLINE });
    expect(n.table.players[0]!.dropped).toBe(true);
    expect(n.table.players[0]!.score).toBe(drop(g.table, 'p0').players[0]!.score);
  });
  it('the grace is given ONCE per match: offline again later means dropped straight away', () => {
    const m = { ...humanVsBot(), grace: ['p0'] };
    const n = advanceTimedTurn(m, m.deadline + 1, { offline: OFFLINE });
    expect(n.grace).toEqual(['p0']);                 // no second grace
    expect(n.table.players[0]!.dropped).toBe(true);
  });
  it('a different person still has their own grace', () => {
    const m0 = humanVsBot(); const m = { ...m0, grace: ['p1'], table: { ...m0.table, players: m0.table.players.map((p) => ({ ...p, bot: false })) } };
    const n = advanceTimedTurn(m, m.deadline + 1, { offline: OFFLINE });
    expect(n.grace).toEqual(['p1', 'p0']); expect(n.reconnecting).toBe('p0');
  });
});

describe('Rummy: reconnect within the grace = no penalty', () => {
  it('back online and plays inside the grace: no drop, no missed turn, "Reconnecting…" is cleared', () => {
    const m = humanVsBot(); const g = advanceTimedTurn(m, m.deadline + 1, { offline: OFFLINE });
    expect(g.reconnecting).toBe('p0');
    const moved = applyAction(g, 0, { type: 'draw', from: 'deck' });
    expect(moved.reconnecting).toBeNull(); expect(moved.table.players[0]!.dropped).toBe(false); expect(moved.missed?.['p0']).toBeUndefined();
    expect(moved.grace).toEqual(['p0']);             // the one grace is used up, the match goes on
  });
  it('back online but idle until the grace ends: the normal missed turn (played for), never a drop', () => {
    const m = humanVsBot(); const g = advanceTimedTurn(m, m.deadline + 1, { offline: OFFLINE });
    const n = advanceTimedTurn(g, g.deadline + 1, { offline: NOBODY });
    expect(n.table.players[0]!.dropped).toBe(false); expect(n.missed?.['p0']).toBe(1); expect(n.reconnecting).toBeNull();
  });
});

describe('Rummy: tournament and computer rules are unchanged', () => {
  it('3-misses rule: an offline person is thrown out by the same rule (forfeit, not a drop) when the count is reached', () => {
    const m = { ...humanVsBot(), autoForfeit: 1, missed: {} as Record<string, number>, grace: ['p0'] };
    const n = advanceTimedTurn(m, m.deadline + 1, { offline: OFFLINE });
    expect(n.left).toContain('p0'); expect(n.table.players[0]!.left).toBe(true);
  });
  it('a computer is never treated as offline', () => {
    const m0 = humanVsBot(); const m = { ...m0, table: { ...m0.table, turn: 1 } };
    const t = m.deadline - m.turnSeconds! * 1000 + 60_000;
    expect(advanceTimedTurn(m, t, { offline: new Set(['p1']) })).toEqual(advanceTimedTurn(m, t));
  });
});

describe('the disconnect log entries', () => {
  it('a grace and an auto-drop are recorded; ordinary advances record nothing', () => {
    const m = humanVsBot(); const g = advanceTimedTurn(m, m.deadline + 1, { offline: OFFLINE });
    expect(rummyDisconnectEvents(m, g)).toEqual([{ playerId: 'p0', kind: 'grace' }]);
    const d = advanceTimedTurn(g, g.deadline + 1, { offline: OFFLINE });
    expect(rummyDisconnectEvents(g, d)).toEqual([{ playerId: 'p0', kind: 'auto_drop' }]);
    expect(rummyDisconnectEvents(m, advanceTimedTurn(m, m.deadline + 1))).toEqual([]);
  });
});

describe('who is offline', () => {
  const NOW = Date.parse('2026-12-02T10:00:30Z'); const ago = (s: number) => new Date(NOW - s * 1000).toISOString();
  it('offline is more than 10 s without a ping', () => {
    expect(isOffline(ago(9), NOW)).toBe(false); expect(isOffline(ago(10), NOW)).toBe(false); expect(isOffline(ago(11), NOW)).toBe(true);
  });
  it('a person who never pinged is NOT offline (scripts and old seats keep the old behaviour); nonsense is not offline either', () => {
    expect(isOffline(null, NOW)).toBe(false); expect(isOffline(undefined, NOW)).toBe(false); expect(isOffline('not a date', NOW)).toBe(false);
  });
  it('maps seats to ids', () => {
    expect([...offlineSeatIds([{ seat: 0, last_heartbeat: ago(30) }, { seat: 1, last_heartbeat: ago(2) }, { seat: 2, last_heartbeat: null }], NOW)]).toEqual(['p0']);
  });
});

describe('Teen Patti decision', () => {
  it('an offline person gets one grace, then is packed; an online person is packed at the deadline as before', () => {
    expect(tpTimeoutDecision(true, false)).toBe('grace');
    expect(tpTimeoutDecision(true, true)).toBe('pack');
    expect(tpTimeoutDecision(false, false)).toBe('pack');
    expect(tpTimeoutDecision(false, true)).toBe('pack');
  });
});
