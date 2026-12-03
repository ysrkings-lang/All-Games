import { describe, expect, it } from 'vitest';
import { createMatch, type Match } from '@/game/match';
import { advanceRummyRooms, type RummyDeps } from './rummy-advance';
import { createScheduler, isRecent, safeMessage } from './scheduler';

// A human whose turn deadline has passed (the other seat is a computer).
function stuckMatch(): Match {
  const m = createMatch(['Human', 'Bot'], 1, 30);
  return { ...m, table: { ...m.table, turn: 0, phase: 'draw' as const, players: m.table.players.map((p, i) => ({ ...p, bot: i === 1 })) }, deadline: 1_000 };
}
// An in-memory room with a version, like commit_rummy_state: the commit only applies when the version still matches.
function fakeStore(initial: Match, opts: { versionMovesFirst?: boolean } = {}) {
  const room = { id: 'r1', version: 5, match: initial, status: 'playing' as string };
  const commits: string[] = []; const finished: string[] = [];
  const deps: RummyDeps = {
    listPlaying: async () => (room.status === 'playing' ? [{ id: room.id, version: room.version }] : []),
    loadMatch: async () => { if (opts.versionMovesFirst) { room.version++; opts.versionMovesFirst = false; } return room.match; },
    commit: async (_id, expected, match, status) => { if (expected !== room.version) return false; room.version++; room.match = match; room.status = status; commits.push(status); return true; },
    finished: async (id) => { finished.push(id); },
    now: () => 10_000_000,
  };
  return { room, deps, commits, finished };
}

describe('Rummy advance', () => {
  it('a passed deadline advances the table once; running again right away changes nothing', async () => {
    const s = fakeStore(stuckMatch());
    expect(await advanceRummyRooms(s.deps)).toBe(1);
    expect(s.room.version).toBe(6);
    expect(await advanceRummyRooms(s.deps)).toBe(0); // the new deadline is in the future
    expect(s.commits).toHaveLength(1);
  });
  it('a version conflict is skipped: no commit, no crash, nothing advanced', async () => {
    const s = fakeStore(stuckMatch(), { versionMovesFirst: true });
    const before = s.room.match;
    expect(await advanceRummyRooms(s.deps)).toBe(0);
    expect(s.commits).toHaveLength(0); expect(s.room.match).toBe(before);
  });
  it('a table that is not due is left alone', async () => {
    const m = stuckMatch(); const s = fakeStore({ ...m, deadline: 99_000_000 });
    expect(await advanceRummyRooms(s.deps)).toBe(0); expect(s.commits).toHaveLength(0);
  });
  it('one broken table does not stop the next one', async () => {
    const lines: string[] = []; const good = fakeStore(stuckMatch());
    const deps: RummyDeps = { ...good.deps, listPlaying: async () => [{ id: 'bad', version: 1 }, { id: 'r1', version: good.room.version }], loadMatch: async (id) => { if (id === 'bad') throw new Error('boom'); return good.room.match; } };
    expect(await advanceRummyRooms(deps, (l) => lines.push(l))).toBe(1);
    expect(lines).toHaveLength(1); expect(lines[0]).toContain('boom');
  });
  it('after a finished match the finish hook runs (tournament / coins)', async () => {
    // a human who already forfeited three times is out: the match ends on the next advance
    const m = stuckMatch(); const lastTurn: Match = { ...m, autoForfeit: 3, missed: { p0: 2 } };
    const s = fakeStore(lastTurn);
    expect(await advanceRummyRooms(s.deps)).toBe(1);
    expect(s.commits[0]).toBe('finished'); expect(s.finished).toEqual(['r1']);
  });
});

describe('scheduler', () => {
  it('one task error does not stop the others, and it is logged as one clean line', async () => {
    const lines: string[] = []; let ok = 0; let t = 0;
    const s = createScheduler([
      { name: 'bad', everyMs: 1000, run: async () => { throw new Error('permission denied for function x ' + 'a'.repeat(60)); } },
      { name: 'good', everyMs: 1000, run: async () => { ok++; } },
    ], (l) => lines.push(l), () => t);
    await s.tick(); t = 1000; await s.tick(); t = 2000; await s.tick();
    expect(ok).toBe(3); expect(lines).toHaveLength(1); // the same error is logged once, not every second
    expect(lines[0] ?? '').toMatch(/^\[worker\] bad failed: permission denied for function x /);
    expect(lines[0] ?? '').not.toContain('a'.repeat(40)); expect((lines[0] ?? '').length).toBeLessThan(200);
  });
  it('a task runs again only when it is due, and never twice at the same time', async () => {
    let runs = 0; let release: () => void = () => undefined; let t = 0;
    const s = createScheduler([{ name: 'slow', everyMs: 100, run: () => new Promise<void>((res) => { runs++; release = res; }) }], () => undefined, () => t);
    const first = s.tick(); t = 500; await s.tick(); // still busy: not started again
    expect(runs).toBe(1); release(); await first; t = 700; const second = s.tick(); expect(runs).toBe(2); release(); await second;
  });
  it('a failing log function cannot crash the loop; messages never carry long keys', async () => {
    const s = createScheduler([{ name: 'x', everyMs: 10, run: async () => { throw new Error('bad'); } }], () => { throw new Error('log broke'); });
    await expect(s.tick()).resolves.toBeUndefined();
    expect(safeMessage(new Error('key ' + 'sbp_' + 'x'.repeat(50)))).toBe('key …');
  });
  it('after an error the task waits onErrorDelayMs', async () => {
    let t = 0; let runs = 0;
    const s = createScheduler([{ name: 'a', everyMs: 1000, onErrorDelayMs: 60_000, run: async () => { runs++; throw new Error('denied'); } }], () => undefined, () => t);
    await s.tick(); t = 5000; await s.tick(); t = 59_000; await s.tick(); expect(runs).toBe(1); t = 61_000; await s.tick(); expect(runs).toBe(2);
  });
});

describe('Aviator idle guard', () => {
  const NOW = Date.parse('2026-12-01T12:00:00Z');
  it('isRecent: a bet 4 minutes ago counts, 6 minutes ago and none do not', () => {
    expect(isRecent('2026-12-01T11:56:00Z', NOW)).toBe(true);
    expect(isRecent('2026-12-01T11:54:00Z', NOW)).toBe(false);
    expect(isRecent(null, NOW)).toBe(false); expect(isRecent('not a date', NOW)).toBe(false);
  });
  it('idle: the tick is skipped, with no run and no log line', async () => {
    let ticks = 0; const lines: string[] = [];
    const s = createScheduler([{ name: 'aviator', everyMs: 1000, shouldRun: async () => false, run: async () => { ticks++; } }], (l) => lines.push(l), () => 0);
    await s.tick(); expect(ticks).toBe(0); expect(lines).toHaveLength(0);
  });
  it('recent bet: the tick runs; the guard is asked again on the next due time', async () => {
    let ticks = 0; let active = true; let t = 0;
    const s = createScheduler([{ name: 'aviator', everyMs: 1000, shouldRun: async () => active, run: async () => { ticks++; } }], () => undefined, () => t);
    await s.tick(); t = 1000; await s.tick(); active = false; t = 2000; await s.tick();
    expect(ticks).toBe(2);
  });
  it('a guard that fails is logged once like any task error and never crashes the loop', async () => {
    const lines: string[] = [];
    const s = createScheduler([{ name: 'aviator', everyMs: 1000, shouldRun: async () => { throw new Error('db down'); }, run: async () => undefined }], (l) => lines.push(l), () => 0);
    await expect(s.tick()).resolves.toBeUndefined(); expect(lines).toEqual(['[worker] aviator failed: db down']);
  });
});
