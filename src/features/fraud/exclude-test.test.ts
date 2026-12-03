import { describe, expect, it } from 'vitest';
import { excludeTestUsers, loadTestUserIds, runFraudScan, runRules, type FraudInput } from './fraud.server';

const NOW = Date.parse('2026-12-02T10:00:00Z');
const iso = (minAgo: number) => new Date(NOW - minAgo * 60_000).toISOString();
const dev = (u: string, device = 'D1', ip = 'I1') => ({ user_id: u, ip_hash: ip, device_hash: device, last_seen: iso(10) });
const empty: FraudInput = { devices: [], matches: [], results: [], fast: [], claims: [] };

describe('test users are ignored by the fraud rules', () => {
  it('without exclusion, 4 accounts on one device are flagged (4 flags)', () => {
    const input = { ...empty, devices: ['a', 'b', 'c', 'd'].map((u) => dev(u)) };
    expect(runRules(input, NOW).filter((f) => f.rule === 1).length).toBeGreaterThan(0);
  });
  it('4 accounts on one device where 3 are test users: no flag at all', () => {
    const input = { ...empty, devices: ['real', 't1', 't2', 't3'].map((u) => dev(u)) };
    const cleaned = excludeTestUsers(input, new Set(['t1', 't2', 't3']));
    expect(runRules(cleaned, NOW)).toEqual([]);
  });
  it('a real player is still flagged when 4 REAL accounts share a device, even if test users share it too', () => {
    const input = { ...empty, devices: ['r1', 'r2', 'r3', 'r4', 't1'].map((u) => dev(u)) };
    const flags = runRules(excludeTestUsers(input, new Set(['t1'])), NOW).filter((f) => f.rule === 1);
    expect([...new Set(flags.map((f) => f.userId))].sort()).toEqual(['r1', 'r2', 'r3', 'r4']);
  });
  it('test users never get a win-rate, speed or claim flag', () => {
    const results = Array.from({ length: 60 }, () => ({ user: 't1', won: true }));
    const fast = Array.from({ length: 12 }, () => ({ user: 't1', ms: 100, at: iso(5) }));
    const input = { ...empty, results, fast };
    expect(runRules(input, NOW).length).toBeGreaterThan(0);
    expect(runRules(excludeTestUsers(input, new Set(['t1'])), NOW)).toEqual([]);
  });
  it('a match keeps its real players; a test-only match disappears', () => {
    const m = (players: string[]) => ({ match: 'm', game: 'rummy' as const, at: iso(5), players: players.map((user) => ({ user, won: false })) });
    const out = excludeTestUsers({ ...empty, matches: [m(['r', 't']), m(['t', 't2'])] }, new Set(['t', 't2']));
    expect(out.matches).toHaveLength(1); expect(out.matches[0]!.players.map((p) => p.user)).toEqual(['r']);
  });
  it('with no test users nothing changes', () => {
    const input = { ...empty, devices: [dev('a')] };
    expect(excludeTestUsers(input, new Set())).toBe(input);
  });
});

describe('finding the test users', () => {
  const users = (list: { id: string; app_metadata?: Record<string, unknown> }[]) => ({ auth: { admin: { listUsers: async () => ({ data: { users: list }, error: null }) } } });
  it('only accounts with app_metadata.test_user === true count', async () => {
    const db = users([{ id: 'a', app_metadata: { test_user: true } }, { id: 'b', app_metadata: { test_user: 'true' } }, { id: 'c', app_metadata: {} }, { id: 'd' }]);
    expect([...(await loadTestUserIds(db))]).toEqual(['a']);
  });
  it('a name or email that merely looks like a test account is NOT enough (cannot be used to dodge the rules)', async () => {
    const db = users([{ id: 'x', app_metadata: { provider: 'email' } }]);
    expect((await loadTestUserIds(db)).size).toBe(0);
  });
  it('if the list cannot be read the scan carries on with no exclusions', async () => {
    expect((await loadTestUserIds({ auth: { admin: { listUsers: async () => { throw new Error('down'); } } } })).size).toBe(0);
    expect((await loadTestUserIds({})).size).toBe(0);
    expect((await loadTestUserIds({ auth: { admin: { listUsers: async () => ({ data: null, error: { message: 'x' } }) } } })).size).toBe(0);
  });
  it('runFraudScan saves no flag for test users', async () => {
    const saved: unknown[] = [];
    const table = (rows: unknown[]) => { const q: any = { select: () => q, gte: () => q, order: () => q, range: async () => ({ data: rows, error: null }), not: () => q, eq: () => q, like: () => q, in: async () => ({ data: [], error: null }) }; return q; };
    const db: any = {
      auth: { admin: { listUsers: async () => ({ data: { users: ['t1', 't2', 't3', 't4'].map((id) => ({ id, app_metadata: { test_user: true } })) }, error: null }) } },
      from: (name: string) => name === 'login_devices' ? table(['t1', 't2', 't3', 't4'].map((u) => ({ user_id: u, ip_hash: 'I', device_hash: 'D', last_seen: new Date(NOW - 60_000).toISOString() }))) : name === 'fraud_flags' ? { upsert: (rows: unknown[]) => { saved.push(...rows); return { select: async () => ({ data: rows, error: null }) }; } } : table([]),
    };
    expect(await runFraudScan(db, NOW)).toEqual({ found: 0, saved: 0 });
    expect(saved).toEqual([]);
  });
});
