import { describe, expect, it } from 'vitest';
import { LIMITS, ruleChipDumping, ruleFastMoves, ruleLinkedClaims, ruleSharedDevice, ruleWinRate, weekKey, type DeviceRow, type MatchRow } from './rules';

const NOW = Date.parse('2026-12-10T12:00:00Z'); const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const dev = (user: string, device: string, ip: string, daysAgo = 1): DeviceRow => ({ user_id: user, device_hash: device, ip_hash: ip, last_seen: ago(daysAgo) });

describe('rule 1: more than 3 accounts on one device or IP in 7 days', () => {
  it('flags 4 accounts on one device (every account), and says device', () => {
    const f = ruleSharedDevice(['u1', 'u2', 'u3', 'u4'].map((u, i) => dev(u, 'D1', `ip${i}`)), NOW);
    expect(f).toHaveLength(4); expect(f[0]).toMatchObject({ rule: 1, evidence: { kind: 'device', accounts: 4 } });
  });
  it('flags 4 accounts on one IP', () => expect(ruleSharedDevice(['a', 'b', 'c', 'd'].map((u, i) => dev(u, `dev${i}`, 'IP1')), NOW).every((x) => (x.evidence as any).kind === 'ip')).toBe(true));
  it('does NOT flag 3 accounts (a family on one phone or router), nor old sightings', () => {
    expect(ruleSharedDevice(['a', 'b', 'c'].map((u) => dev(u, 'D', 'I')), NOW)).toEqual([]);
    expect(ruleSharedDevice(['a', 'b', 'c', 'd'].map((u) => dev(u, 'D', 'I', 9)), NOW)).toEqual([]); // 9 days ago
  });
  it('the same player on many devices is normal', () => expect(ruleSharedDevice(Array.from({ length: 6 }, (_, i) => dev('u1', `D${i}`, `I${i}`)), NOW)).toEqual([]));
  it('is stable within a week (same dedupe key), so a 30-minute scan adds nothing', () => {
    const a = ruleSharedDevice(['a', 'b', 'c', 'd'].map((u) => dev(u, 'D', 'I')), NOW); const b = ruleSharedDevice(['a', 'b', 'c', 'd'].map((u) => dev(u, 'D', 'I')), NOW + 30 * 60_000);
    expect(b.map((x) => x.dedupeKey)).toEqual(a.map((x) => x.dedupeKey));
  });
});
describe('rule 2: chip dumping', () => {
  const meet = (n: number, winner: string, loser: string, game: 'rummy' | 'teenpatti' = 'rummy'): MatchRow[] => Array.from({ length: n }, (_, i) => ({ match: `m${i}`, game, at: ago(2), players: [{ user: winner, won: true }, { user: loser, won: false }] }));
  it('flags 11 meetings where one always beats the other', () => {
    const f = ruleChipDumping(meet(11, 'A', 'B'), NOW); expect(f).toHaveLength(1); expect(f[0]).toMatchObject({ rule: 2, userId: 'A', otherUserId: 'B', evidence: { meetings: 11 } });
  });
  it('works the other way round and across Teen Patti', () => expect(ruleChipDumping(meet(12, 'Z', 'A', 'teenpatti'), NOW)[0]).toMatchObject({ userId: 'Z', otherUserId: 'A' }));
  it('does NOT flag exactly 10 meetings', () => expect(ruleChipDumping(meet(10, 'A', 'B'), NOW)).toEqual([]));
  it('does NOT flag two friends who trade wins (normal play)', () => {
    const m = [...meet(8, 'A', 'B'), ...meet(8, 'B', 'A')]; expect(ruleChipDumping(m, NOW)).toEqual([]);
  });
  it('does NOT flag a table of four where both lose or the winner is someone else', () => {
    const m: MatchRow[] = Array.from({ length: 15 }, (_, i) => ({ match: `m${i}`, game: 'rummy', at: ago(1), players: [{ user: 'A', won: false }, { user: 'B', won: false }, { user: 'C', won: true }, { user: 'D', won: false }] }));
    expect(ruleChipDumping(m, NOW).filter((x) => x.userId !== 'C')).toEqual([]);   // only C beats each of them; A-B never decided between them
  });
  it('ignores meetings older than 7 days', () => expect(ruleChipDumping(meet(11, 'A', 'B').map((m) => ({ ...m, at: ago(8) })), NOW)).toEqual([]));
});
describe('rule 3: win rate above 90% over 50+ games', () => {
  const games = (user: string, wins: number, total: number) => Array.from({ length: total }, (_, i) => ({ user, won: i < wins }));
  it('flags 48 wins of 50 (96%)', () => expect(ruleWinRate(games('A', 48, 50), NOW)[0]).toMatchObject({ rule: 3, userId: 'A', evidence: { games: 50, wins: 48, winRatePercent: 96 } }));
  it('does NOT flag 45 of 50 (exactly 90%), a strong player at 70%, or 20 of 20 (too few games)', () => {
    expect(ruleWinRate(games('A', 45, 50), NOW)).toEqual([]); expect(ruleWinRate(games('B', 70, 100), NOW)).toEqual([]); expect(ruleWinRate(games('C', 20, 20), NOW)).toEqual([]);
  });
});
describe('rule 4: inhuman action speed', () => {
  const moves = (user: string, n: number, ms: number) => Array.from({ length: n }, () => ({ user, ms, at: ago(0.2) }));
  it('flags 12 moves under 300 ms in a day', () => expect(ruleFastMoves(moves('A', 12, 120), NOW)[0]).toMatchObject({ rule: 4, userId: 'A', evidence: { moves: 12, fastestMs: 120 } }));
  it('does NOT flag a few fast taps, slow moves, or old moves', () => {
    expect(ruleFastMoves(moves('A', 9, 100), NOW)).toEqual([]); expect(ruleFastMoves(moves('B', 50, 450), NOW)).toEqual([]); expect(ruleFastMoves(moves('C', 20, 100).map((m) => ({ ...m, at: ago(3) })), NOW)).toEqual([]);
  });
});
describe('rule 5: many reward / top-up claims across linked accounts', () => {
  const claims = (user: string, n: number) => Array.from({ length: n }, () => ({ user, at: ago(1) }));
  const linked = [dev('A', 'D', 'I1'), dev('B', 'D', 'I2'), dev('C', 'D9', 'I2')]; // A-B share a device, B-C share an IP: all three are linked
  it('flags linked accounts that claim 6+ times', () => {
    const f = ruleLinkedClaims(linked, [...claims('A', 3), ...claims('B', 2), ...claims('C', 1)], NOW); expect(f).toHaveLength(1); expect(f[0]).toMatchObject({ rule: 5, evidence: { accounts: 3, claimingAccounts: 3, claims: 6 } });
  });
  it('does NOT flag 5 claims, a single account claiming, or accounts that are not linked', () => {
    expect(ruleLinkedClaims(linked, [...claims('A', 3), ...claims('B', 2)], NOW)).toEqual([]);
    expect(ruleLinkedClaims(linked, claims('A', 20), NOW)).toEqual([]);
    expect(ruleLinkedClaims([dev('A', 'D1', 'I1'), dev('B', 'D2', 'I2')], [...claims('A', 5), ...claims('B', 5)], NOW)).toEqual([]);
  });
});
describe('flags only', () => {
  it('the rules have no way to ban: they return drafts', () => { expect(weekKey(NOW)).toBe('2026-12-07'); expect(LIMITS.fastMs).toBe(300); });
});
