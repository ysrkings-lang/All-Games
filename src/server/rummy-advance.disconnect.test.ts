import { describe, expect, it, vi } from 'vitest';
import { advanceRummyRooms, type RummyDeps } from './rummy-advance';
import { createMatch, type Match } from '@/game/match';
import { RUMMY_GRACE_MS, type DisconnectEvent } from '@/game/liveness';

const dueHumanMatch = (): Match => {
  const m = createMatch(['Human', 'Bot'], 1, 30);
  return { ...m, deadline: 1_000, table: { ...m.table, turn: 0, phase: 'draw' as const, players: m.table.players.map((p, i) => ({ ...p, bot: i === 1 })) } };
};
function deps(match: Match, over: Partial<RummyDeps> = {}) {
  const committed: Match[] = []; const record = vi.fn(async (_r: string, _e: DisconnectEvent[]) => undefined);
  const d: RummyDeps = {
    listPlaying: async () => [{ id: 'r1', version: 3 }], loadMatch: async () => match,
    commit: vi.fn(async (_r, _v, m) => { committed.push(m); return true; }), finished: vi.fn(async () => undefined),
    offline: vi.fn(async () => new Set(['p0'])), record, now: () => 2_000, ...over,
  };
  return { d, committed, record };
}

describe('the worker and disconnect protection', () => {
  it('an offline person whose turn ran out gets the grace: committed with +45 s, "Reconnecting…", and the grace is logged', async () => {
    const { d, committed, record } = deps(dueHumanMatch());
    expect(await advanceRummyRooms(d)).toBe(1);
    expect(committed[0]!.reconnecting).toBe('p0'); expect(committed[0]!.deadline).toBe(2_000 + RUMMY_GRACE_MS); expect(committed[0]!.grace).toEqual(['p0']);
    expect(record).toHaveBeenCalledWith('r1', [{ playerId: 'p0', kind: 'grace' }]);
  });
  it('after the grace, still offline: an auto-drop is committed and logged', async () => {
    const m = dueHumanMatch(); const granted = { ...m, grace: ['p0'] };
    const { d, committed, record } = deps(granted);
    await advanceRummyRooms(d);
    expect(committed[0]!.table.players[0]!.dropped).toBe(true);
    expect(record).toHaveBeenCalledWith('r1', [{ playerId: 'p0', kind: 'auto_drop' }]);
  });
  it('an online person who runs out of time is played for as before: no grace, nothing logged', async () => {
    const { d, committed, record } = deps(dueHumanMatch(), { offline: vi.fn(async () => new Set<string>()) });
    await advanceRummyRooms(d);
    expect(committed[0]!.grace).toBeUndefined(); expect(committed[0]!.table.players[0]!.dropped).toBe(false); expect(record).not.toHaveBeenCalled();
  });
  it('the offline list is only asked for when a PERSON\'s turn is due (not on every computer move, not when nothing is due)', async () => {
    const bot = dueHumanMatch(); bot.table = { ...bot.table, turn: 1 };
    const a = deps(bot); await advanceRummyRooms(a.d); expect(a.d.offline).not.toHaveBeenCalled();
    const notDue = { ...dueHumanMatch(), deadline: 99_999 };
    const b = deps(notDue); await advanceRummyRooms(b.d); expect(b.d.offline).not.toHaveBeenCalled();
    const c = deps(dueHumanMatch()); await advanceRummyRooms(c.d); expect(c.d.offline).toHaveBeenCalledTimes(1);
  });
  it('if the offline list cannot be read (for example migration 0041 is missing) the old behaviour applies', async () => {
    const { d, committed } = deps(dueHumanMatch(), { offline: vi.fn(async () => { throw new Error('no table'); }) });
    await advanceRummyRooms(d);
    expect(committed[0]!.grace).toBeUndefined(); expect(committed[0]!.table.players[0]!.dropped).toBe(false);
  });
  it('without the offline hook at all nothing changes', async () => {
    const { d, committed } = deps(dueHumanMatch()); delete (d as { offline?: unknown }).offline;
    await advanceRummyRooms(d); expect(committed[0]!.grace).toBeUndefined();
  });
  it('a lost version race logs nothing', async () => {
    const { d, record } = deps(dueHumanMatch(), { commit: vi.fn(async () => false) });
    expect(await advanceRummyRooms(d)).toBe(0); expect(record).not.toHaveBeenCalled();
  });
  it('a failing log never stops the table', async () => {
    const { d } = deps(dueHumanMatch(), { record: vi.fn(async () => { throw new Error('log down'); }) });
    expect(await advanceRummyRooms(d)).toBe(1);
  });
});
