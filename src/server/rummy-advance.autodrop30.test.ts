import { describe, expect, it, vi } from 'vitest';
import { advanceRummyRooms, type RummyDeps } from './rummy-advance';
import { createMatch, type Match } from '@/game/match';
import { DISCONNECT_DROP_MS, longOfflineSeatIds, type DisconnectEvent } from '@/game/liveness';

// A person is on turn with 20 s of the turn timer still to run: only the 30-second disconnect rule can drop them now.
const NOW = 100_000;
const onTurn = (): Match => {
  const m = createMatch(['Human', 'Other', 'Bot'], 1, 30);
  return { ...m, deadline: NOW + 20_000, table: { ...m.table, turn: 0, phase: 'draw' as const, players: m.table.players.map((p, i) => ({ ...p, bot: i === 2 })) } };
};
/** The heartbeat of p0 was `silentMs` ago. */
const hb = (silentMs: number) => [{ seat: 0, last_heartbeat: new Date(NOW - silentMs).toISOString() }, { seat: 1, last_heartbeat: new Date(NOW - 1_000).toISOString() }];
function run(match: Match, silentMs: number) {
  const committed: Match[] = []; const record = vi.fn(async (_r: string, _e: DisconnectEvent[]) => undefined);
  const d: RummyDeps = {
    listPlaying: async () => [{ id: 'r1', version: 1 }], loadMatch: async () => match,
    commit: vi.fn(async (_r, _v, m) => { committed.push(m); return true; }), finished: vi.fn(async () => undefined),
    offlineLong: async () => longOfflineSeatIds(hb(silentMs), NOW), record, now: () => NOW,
  };
  return { d, committed, record };
}

describe('30-second auto-drop on disconnect', () => {
  it('the rule: silent for 30 s or more; never pinged is not offline', () => {
    expect([...longOfflineSeatIds(hb(29_999), NOW)]).toEqual([]);
    expect([...longOfflineSeatIds(hb(DISCONNECT_DROP_MS), NOW)]).toEqual(['p0']);
    expect([...longOfflineSeatIds([{ seat: 0, last_heartbeat: null }], NOW)]).toEqual([]);
    expect([...longOfflineSeatIds([{ seat: 0, last_heartbeat: 'garbage' }], NOW)]).toEqual([]);
  });
  it('1. back after 10 s: no drop', async () => { const { d, committed } = run(onTurn(), 10_000); expect(await advanceRummyRooms(d)).toBe(0); expect(committed).toEqual([]); });
  it('2. back after 25 s: no drop', async () => { const { d, committed } = run(onTurn(), 25_000); expect(await advanceRummyRooms(d)).toBe(0); expect(committed).toEqual([]); });
  it('3/4. silent for 30 s (lost internet or the app was closed): the normal drop, committed and logged', async () => {
    const { d, committed, record } = run(onTurn(), 30_000);
    expect(await advanceRummyRooms(d)).toBe(1);
    const p = committed[0]!.table.players[0]!;
    expect(p.dropped).toBe(true); expect(p.score).toBeGreaterThan(0); // the existing drop points
    expect(committed[0]!.table.turn).not.toBe(0); // the game moved on to the next player
    expect(record).toHaveBeenCalledWith('r1', [{ playerId: 'p0', kind: 'auto_drop' }]);
  });
  it('5. back after 35 s: stays dropped, and nothing is dropped twice', async () => {
    const first = run(onTurn(), 30_000); await advanceRummyRooms(first.d);
    const after = first.committed[0]!;
    const again = run(after, 35_000); // the player is back (or still gone): the table is read again
    expect(await advanceRummyRooms(again.d)).toBe(0);
    expect(again.committed).toEqual([]); expect(after.table.players[0]!.dropped).toBe(true);
  });
  it('6. a restart of the server in the middle: a fresh pass on the same saved heartbeat gives the same single drop', async () => {
    const a = run(onTurn(), 31_000), b = run(onTurn(), 31_000);
    await advanceRummyRooms(a.d); await advanceRummyRooms(b.d);
    expect(a.committed[0]!.table.players[0]!.dropped).toBe(true); expect(b.committed[0]!.table.players[0]!.dropped).toBe(true);
  });
  it('7. many passes and many offline events: one drop only (a lost version race commits nothing)', async () => {
    const { d, committed } = run(onTurn(), 40_000); (d.commit as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false);
    expect(await advanceRummyRooms(d)).toBe(0); expect(committed).toEqual([]); // somebody else moved first
    expect(await advanceRummyRooms(d)).toBe(1); expect(committed).toHaveLength(1);
  });
  it('8. the deal already ended while counting: no drop, the offline list is not even read', async () => {
    const m = onTurn(); const over = { ...m, table: { ...m.table, phase: 'over' as const } };
    const { d, committed } = run(over, 60_000); const spy = vi.spyOn(d, 'offlineLong');
    await advanceRummyRooms(d); expect(spy).not.toHaveBeenCalled(); expect(committed.every((c) => c.table.players[0]!.dropped === false)).toBe(true);
  });
  it('not on a computer\'s turn, and a person who is not on turn is not dropped out of turn', async () => {
    const m = onTurn(); const botTurn = { ...m, table: { ...m.table, turn: 2 } };
    const a = run(botTurn, 60_000); const spy = vi.spyOn(a.d, 'offlineLong'); await advanceRummyRooms(a.d); expect(spy).not.toHaveBeenCalled();
    const other = { ...m, table: { ...m.table, turn: 1 } }; // p0 is silent but it is p1's turn
    const b = run(other, 60_000); await advanceRummyRooms(b.d); expect(b.committed.every((c) => !c.table.players[0]!.dropped)).toBe(true);
  });
  it('an unreadable heartbeat list never stops the table', async () => {
    const { d } = run(onTurn(), 40_000); d.offlineLong = async () => { throw new Error('db'); };
    expect(await advanceRummyRooms(d)).toBe(0);
  });
});
