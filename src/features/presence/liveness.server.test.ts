import { beforeEach, describe, expect, it, vi } from 'vitest';

// A tiny fake of the admin database client: just enough select / insert for the presence helpers.
type Row = Record<string, any>;
const state = { player_heartbeats: [] as Row[], room_players: [] as Row[], disconnect_events: [] as Row[], broken: new Set<string>() };
function from(table: keyof typeof state & string) {
  const filters: [string, unknown][] = []; let inList: [string, unknown[]] | null = null;
  const run = () => {
    if (state.broken.has(table)) return { data: null, error: { code: '42P01', message: 'missing' } };
    const rows = (state[table] as Row[]).filter((r) => filters.every(([c, v]) => r[c] === v) && (!inList || inList[1].includes(r[inList[0]])));
    return { data: rows, error: null };
  };
  const q: any = {
    select: () => q, eq: (c: string, v: unknown) => { filters.push([c, v]); return q; }, in: (c: string, v: unknown[]) => { inList = [c, v]; return q; }, limit: () => q,
    insert: (row: Row) => {
      if (state.broken.has(table)) return Promise.resolve({ error: { code: '42P01' } });
      if (table === 'disconnect_events' && row['kind'] === 'grace' && state.disconnect_events.some((e) => e['kind'] === 'grace' && e['game'] === row['game'] && e['ref'] === row['ref'] && e['user_id'] === row['user_id'])) return Promise.resolve({ error: { code: '23505' } });
      (state[table] as Row[]).push(row); return Promise.resolve({ error: null });
    },
    then: (res: (v: unknown) => unknown) => Promise.resolve(run()).then(res),
  };
  return q;
}
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { from: (t: string) => from(t as never) } }));
const mod = await import('./liveness.server');

const NOW = Date.parse('2026-12-02T10:00:30Z'); const ago = (s: number) => new Date(NOW - s * 1000).toISOString();
beforeEach(() => { state.player_heartbeats = []; state.room_players = []; state.disconnect_events = []; state.broken.clear(); });

describe('heartbeats and who is offline', () => {
  it('a person with an old ping is offline, a fresh ping is online, and a person who never pinged is not offline', async () => {
    state.room_players = [{ room_id: 'r', user_id: 'u0', seat: 0 }, { room_id: 'r', user_id: 'u1', seat: 1 }, { room_id: 'r', user_id: 'u2', seat: 2 }];
    state.player_heartbeats = [{ user_id: 'u0', game: 'rummy', last_heartbeat: ago(25) }, { user_id: 'u1', game: 'rummy', last_heartbeat: ago(3) }];
    expect([...(await mod.rummyOfflineIds('r', NOW))]).toEqual(['p0']);
  });
  it('only the heartbeat of the same GAME counts', async () => {
    state.room_players = [{ room_id: 'r', user_id: 'u0', seat: 0 }];
    state.player_heartbeats = [{ user_id: 'u0', game: 'aviator', last_heartbeat: ago(60) }];
    expect((await mod.rummyOfflineIds('r', NOW)).size).toBe(0);
    expect(await mod.userIsOffline('u0', 'aviator', NOW)).toBe(true);
    expect(await mod.userIsOffline('u0', 'teenpatti', NOW)).toBe(false);
  });
  it('fails OPEN: with the tables missing nobody is offline', async () => {
    state.broken.add('player_heartbeats'); state.broken.add('room_players');
    expect((await mod.rummyOfflineIds('r', NOW)).size).toBe(0);
    expect(await mod.userIsOffline('u0', 'teenpatti', NOW)).toBe(false);
  });
});

describe('the one grace per round', () => {
  it('Teen Patti: the first grace is given, a second one for the same person and round is refused', async () => {
    expect(await mod.tryGrantGrace('u0', 'teenpatti', 'round-1')).toBe(true);
    expect(await mod.graceUsedFor('u0', 'teenpatti', 'round-1')).toBe(true);
    expect(await mod.tryGrantGrace('u0', 'teenpatti', 'round-1')).toBe(false);
    expect(state.disconnect_events.filter((e) => e['kind'] === 'grace')).toHaveLength(1);
  });
  it('a new round (or another person) gets their own grace', async () => {
    await mod.tryGrantGrace('u0', 'teenpatti', 'round-1');
    expect(await mod.tryGrantGrace('u0', 'teenpatti', 'round-2')).toBe(true);
    expect(await mod.tryGrantGrace('u1', 'teenpatti', 'round-1')).toBe(true);
  });
  it('without the table no grace is given (the old behaviour: pack at the deadline)', async () => {
    state.broken.add('disconnect_events');
    expect(await mod.tryGrantGrace('u0', 'teenpatti', 'round-1')).toBe(false);
    expect(await mod.graceUsedFor('u0', 'teenpatti', 'round-1')).toBe(false);
  });
});

describe('the disconnect log', () => {
  it('Rummy events are written against the right person and room', async () => {
    state.room_players = [{ room_id: 'r1', user_id: 'u0', seat: 0 }, { room_id: 'r1', user_id: 'u1', seat: 1 }];
    await mod.recordRummyEvents('r1', [{ playerId: 'p1', kind: 'grace' }, { playerId: 'p1', kind: 'auto_drop' }]);
    expect(state.disconnect_events.map((e) => [e['user_id'], e['game'], e['ref'], e['kind']])).toEqual([['u1', 'rummy', 'r1', 'grace'], ['u1', 'rummy', 'r1', 'auto_drop']]);
  });
  it('logging never throws, even when the table is missing', async () => {
    state.broken.add('disconnect_events');
    await expect(mod.logDisconnects([{ user_id: 'u', game: 'teenpatti', ref: 'x', kind: 'auto_pack' }])).resolves.toBeUndefined();
  });
  it('counts per player can be read back by kind (what the fraud rules will use)', async () => {
    await mod.logDisconnects([{ user_id: 'u0', game: 'aviator', ref: 'r1', kind: 'auto_cashout' }, { user_id: 'u0', game: 'aviator', ref: 'r2', kind: 'auto_cashout' }, { user_id: 'u0', game: 'teenpatti', ref: 'x', kind: 'auto_pack' }]);
    const count = (k: string) => state.disconnect_events.filter((e) => e['user_id'] === 'u0' && e['kind'] === k).length;
    expect(count('auto_cashout')).toBe(2); expect(count('auto_pack')).toBe(1);
  });
});
