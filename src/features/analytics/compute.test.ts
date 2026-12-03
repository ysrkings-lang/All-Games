import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyLedger, computeCoins, computeOverview, computeRupees, resolveRange, toCsv, daysIn, type EventLite } from './compute';

const NOW = new Date('2026-12-10T12:00:00Z');
const ev = (user: string | null, event: string, at: string, game: string | null = null, meta: Record<string, unknown> = {}): EventLite => ({ user_id: user, event, game, meta, created_at: at });
describe('date ranges', () => {
  it('today, 7d, 30d', () => {
    expect(resolveRange('today', NOW).from.toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(daysIn(resolveRange('7d', NOW))).toHaveLength(7); expect(daysIn(resolveRange('30d', NOW))).toHaveLength(30); expect(daysIn(resolveRange('today', NOW))).toEqual(['2026-12-10']);
  });
  it('custom: both days included, at most 180 days, order checked', () => {
    expect(daysIn(resolveRange('custom', NOW, { from: '2026-12-01', to: '2026-12-03' }))).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(() => resolveRange('custom', NOW, { from: '2026-12-05', to: '2026-12-01' })).toThrow(); expect(() => resolveRange('custom', NOW, { from: '2026-01-01', to: '2026-12-01' })).toThrow(/180/);
  });
});
describe('overview numbers on fake data', () => {
  const r = resolveRange('7d', NOW); // 2026-12-04 .. 2026-12-10
  const events: EventLite[] = [
    ev('a', 'session_start', '2026-12-10T08:00:00Z'), ev('b', 'session_start', '2026-12-10T09:00:00Z'), ev('a', 'login', '2026-12-10T08:00:00Z'), // a twice on the day: counted once
    ev('a', 'session_start', '2026-12-09T08:00:00Z'), ev('c', 'game_start', '2026-12-08T10:00:00Z', 'rummy'),
    ev('d', 'session_start', '2026-11-20T08:00:00Z'), // inside the 30 days before the end (MAU) but outside the range
    ev('z', 'session_start', '2026-10-01T08:00:00Z'), // too old for MAU
    ev('a', 'game_start', '2026-12-10T08:05:00Z', 'rummy'), ev('b', 'game_start', '2026-12-10T08:05:00Z', 'rummy'),
    ev('a', 'game_end', '2026-12-10T08:20:00Z', 'rummy', { outcome: 'completed' }), ev('b', 'game_end', '2026-12-10T08:20:00Z', 'rummy', { outcome: 'abandoned' }),
    ev('a', 'game_start', '2026-12-10T09:00:00Z', 'aviator'), ev('a', 'game_end', '2026-12-10T09:01:00Z', 'aviator', { outcome: 'completed' }),
    ev('a', 'session_end', '2026-12-10T09:30:00Z', null, { seconds: 600 }), ev('b', 'session_end', '2026-12-10T10:00:00Z', null, { seconds: 200 }),
    ev('a', 'error', '2026-12-10T09:10:00Z'), ev('b', 'fast_move', '2026-12-10T09:10:00Z', 'rummy'),
  ];
  const regs = [{ id: 'a', created_at: '2026-12-01T00:00:00Z' }, { id: 'b', created_at: '2026-12-10T07:00:00Z' }, { id: 'c', created_at: '2026-12-08T09:00:00Z' }, { id: 'd', created_at: '2026-11-01T00:00:00Z' }];
  const o = computeOverview(events, regs, [{ day: '2026-12-10', peak: 7 }, { day: '2026-12-09', peak: 4 }], r);
  it('DAU / MAU', () => { expect(o.dau).toBe(2); expect(o.dauSeries.slice(-3)).toEqual([1, 1, 2]); expect(o.mau).toBe(4); }); // a, b, c, d were active in the 30 days before the end; z (October) was not
  it('new registrations and returning players', () => { expect(o.newRegistrations).toBe(2); expect(o.returning).toBe(1); }); // b and c registered inside the range; only a registered earlier AND was active in it (d was not)
  it('game-wise activity, completion rate, abandoned', () => {
    expect(o.games.rummy).toEqual({ starts: 3, completed: 1, abandoned: 1, players: 3 }); expect(o.games.aviator.starts).toBe(1);
    expect(o.completionRate).toBe(66.7); expect(o.abandonedGames).toBe(1);
  });
  it('average session duration, errors, peak', () => { expect(o.avgSessionSeconds).toBe(400); expect(o.sessions).toBe(2); expect(o.errors).toBe(1); expect(o.peakConcurrent).toBe(7); });
  it('a quiet range gives zeros and no completion rate (not 0 percent)', () => {
    const q = computeOverview([], [], [], r); expect(q.dau).toBe(0); expect(q.completionRate).toBeNull(); expect(q.avgSessionSeconds).toBe(0);
  });
});
describe('coins (virtual) are separate from rupees', () => {
  const r = resolveRange('7d', NOW); const at = '2026-12-10T08:00:00Z';
  const ledger = [
    { amount: 100, reason: 'welcome credit', reference: 'signup:u1', created_at: at }, { amount: 20, reason: 'daily', reference: 'daily:u1:2026-12-10', created_at: at },
    { amount: 50, reason: 'x', reference: 'topup:u1:1', created_at: at }, { amount: 500, reason: 'p', reference: 'purchase:abc', created_at: at }, { amount: 25, reason: 'a', reference: 'admin:xyz', created_at: at },
    { amount: 300, reason: 'rummy win', reference: 'rummy-win:r1:u1', created_at: at }, { amount: -100, reason: 'rummy loss', reference: 'rummy-loss:r1:u2', created_at: at },
    { amount: -10, reason: 'bet', reference: 'av-bet:1', created_at: at }, { amount: 30, reason: 'win', reference: 'av-win:1', created_at: at }, { amount: 10, reason: 'refund', reference: 'av-refund:2', created_at: at },
    { amount: -5, reason: 'bet', reference: 'rl-bet:1', created_at: at }, { amount: 10, reason: 'win', reference: 'rl-win:1', created_at: at },
    { amount: 999, reason: 'old', reference: 'signup:old', created_at: '2026-10-01T00:00:00Z' }, // outside the range
  ];
  const c = computeCoins(ledger, [{ type: 'table_bet', amount: -40, created_at: at }, { type: 'table_win', amount: 90, created_at: at }], r);
  it('coins issued', () => { expect(c.issued).toEqual({ welcome: 100, reward: 20, topup: 50, purchase: 500, admin: 25, total: 695 }); });
  it('won / lost per game', () => {
    expect(c.games.rummy).toEqual({ won: 300, lost: 100, net: 200 }); expect(c.games.aviator).toEqual({ won: 30, lost: 0, net: 30 }); // the 10 refund cancels the 10 stake
    expect(c.games.roulette).toEqual({ won: 10, lost: 5, net: 5 }); expect(c.games.teenpatti).toEqual({ won: 90, lost: 40, net: 50 });
  });
  it('classifies references', () => { expect(classifyLedger({ reason: null, reference: 'rummy-loss:a:b' })).toEqual({ bucket: 'game', game: 'rummy', kind: 'loss' }); expect(classifyLedger({ reason: 'zzz', reference: 'q' }).bucket).toBe('other'); });
  it('rupee totals are their own thing: no coins in them', () => {
    const rs = computeRupees([{ status: 'paid', amount_paise: 49900, created_at: at }, { status: 'paid', amount_paise: 10000, created_at: at }, { status: 'pending', amount_paise: 100, created_at: at }, { status: 'failed', amount_paise: 100, created_at: at }, { status: 'refunded', amount_paise: 20000, created_at: at }],
      [{ status: 'paid', amount_paise: 30000, created_at: at }, { status: 'pending', amount_paise: 5000, created_at: at }, { status: 'rejected', amount_paise: 1, created_at: at }], r);
    expect(rs.deposits).toEqual({ paidRupees: 599, paidCount: 2, pendingCount: 1, failedCount: 1, refundedRupees: 200 }); expect(rs.withdrawals).toEqual({ paidRupees: 300, paidCount: 1, pendingRupees: 50, pendingCount: 1, rejectedCount: 1 });
    expect(Object.keys(rs.deposits).join()).not.toMatch(/coin/i); expect(Object.keys(c.issued).join()).not.toMatch(/rupee|paise/i);
  });
  it('the server functions keep the two sources apart', () => {
    const src = readFileSync(join(__dirname, 'analytics.functions.ts'), 'utf8');
    const part = (name: string) => { const i = src.indexOf(`export const ${name}`); const rest = src.slice(i + 10); const j = rest.search(/export const /); return j < 0 ? rest : rest.slice(0, j); };
    expect(part('adminAnalyticsCoins')).not.toMatch(/payment_requests|withdrawal_requests/); expect(part('adminAnalyticsPayments')).not.toMatch(/coin_ledger|tp_wallet_transactions/);
    expect(part('adminAnalyticsPayments')).toMatch(/DEPOSITS_ENABLED/);
  });
});
describe('csv', () => {
  it('escapes commas, quotes and spreadsheet formulas', () => {
    expect(toCsv(['a', 'b'], [['x,y', 'say "hi"'], ['=SUM(A1)', 5], [null, '@cmd']])).toBe('a,b\n"x,y","say ""hi"""\n\'=SUM(A1),5\n,\'@cmd\n');
  });
});
