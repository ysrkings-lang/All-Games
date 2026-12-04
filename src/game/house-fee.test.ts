import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOUSE_FEE_PERCENT, TABLE_LEVELS, houseFee, twoPlayerExample } from './coin-policy';
import { settleCoins } from './coin-settlement';

const human = (balance = 1_000_000) => ({ human: true, balance });
const bot = { human: false, balance: 0 };
const dropper = (balance = 1_000_000) => ({ human: true, balance, dropped: true });

describe('platform fee: the owner\'s rule', () => {
  it('two players put in 5 coins each: the winner gets 9, the house gets 1', () => {
    // pot of 10 = 5 + 5; the winner gets 9 back, so gains 4 on top of their own 5; the loser loses 5
    const r = settleCoins(5, [human(), human()], [0]);
    expect(r.deltas).toEqual([4, -5]); expect(r.fee).toBe(1);
    const gross = 5 + r.deltas[0]!; expect(gross).toBe(9);
  });
  it('the fee is 10%', () => expect(HOUSE_FEE_PERCENT).toBe(10));
  it('at every real table level, 2 players: winner gets 90% of the pot, the house 10%', () => {
    for (const level of TABLE_LEVELS) {
      const ex = twoPlayerExample(level);
      expect(ex.fee).toBe(Math.floor((2 * level) / 10));
      expect(ex.winnerGets).toBe(2 * level - ex.fee);
      expect(ex.winnerNet).toBe(level - ex.fee);
      const r = settleCoins(level, [human(), human()], [1]);
      expect(r.deltas).toEqual([-level, ex.winnerNet]); expect(r.fee).toBe(ex.fee);
    }
  });
  it('25-coin table: winner gets 45 (gains 20), the house 5', () => { const e = twoPlayerExample(25); expect([e.winnerGets, e.winnerNet, e.fee]).toEqual([45, 20, 5]); });
});

describe('platform fee: maths', () => {
  it('no fee when nothing moved', () => { expect(houseFee(0, 1, 1)).toBe(0); expect(houseFee(100, 0, 1)).toBe(0); expect(houseFee(100, 1, 0)).toBe(0); });
  it('4 people, 1 winner: 10% of the 4 stakes', () => expect(houseFee(300, 3, 1)).toBe(40));
  it('4 people, 2 winners: 10% of the 4 stakes', () => expect(houseFee(200, 2, 2)).toBe(40));
  it('rounds down to a whole coin and never exceeds what the losers paid', () => {
    expect(houseFee(1, 1, 1)).toBe(0); expect(houseFee(7, 1, 1)).toBe(1);
    for (let pot = 0; pot <= 200; pot++) for (const [l, w] of [[1, 1], [2, 1], [3, 1], [2, 2], [5, 1]] as const) { const f = houseFee(pot, l, w); expect(f).toBeGreaterThanOrEqual(0); expect(f).toBeLessThanOrEqual(pot); expect(Number.isInteger(f)).toBe(true); }
  });
  it('every coin the losers pay goes to a winner or to the house: nothing is created or lost', () => {
    const cases: [number, Parameters<typeof settleCoins>[1], number[]][] = [
      [25, [human(), human()], [0]], [100, [human(), human(), human(), human()], [3]], [500, [human(), human(), human(), human()], [0, 1]],
      [1000, [human(), dropper(), human()], [1 - 1]], [3000, [human(), human(50), bot], [0]], [25, [human(), human(), human(3)], [2]], [50_000, [human(), human(), bot, bot, bot, human()], [5]],
    ];
    for (const [level, seats, winners] of cases) { const r = settleCoins(level, seats, winners); expect(r.deltas.reduce((a, b) => a + b, 0) + r.fee).toBe(0); if (seats.every((s) => s.human)) expect(r.fee).toBeGreaterThanOrEqual(0); }
  });
  it('a winner never ends with fewer coins than before the match', () => {
    for (const bal of [0, 1, 5, 30, 500]) { const r = settleCoins(500, [human(), human(bal)], [0]); expect(r.deltas[0]).toBeGreaterThanOrEqual(0); }
  });
  it('a computer win keeps what the person paid, a computer-only table and a draw have no fee', () => {
    expect(settleCoins(100, [human(), bot], [1]).fee).toBe(100);
    expect(settleCoins(100, [bot, bot], [0]).fee).toBe(0);
    expect(settleCoins(100, [human(), human()], [0, 1]).fee).toBe(0);
    expect(settleCoins(100, [human(), human()], []).fee).toBe(0);
  });
});

describe('migration 0038 matches the rule', () => {
  const sql = readFileSync(resolve(process.cwd(), 'drizzle/migrations/0038_house_fee.sql'), 'utf8');
  it('uses the same percent as HOUSE_FEE_PERCENT', () => {
    const m = sql.match(/fee_pct constant integer := (\d+);/);
    expect(m).not.toBeNull(); expect(Number(m![1])).toBe(HOUSE_FEE_PERCENT);
  });
  it('writes the fee once per room, never touches tournaments or chip tables, and is admin-read only', () => {
    expect(sql).toContain("'rummy-fee:' || rid::text");
    expect(sql).toMatch(/reference text NOT NULL UNIQUE/);
    expect(sql).toMatch(/ON CONFLICT \(reference\) DO NOTHING RETURNING id INTO ins;\s*IF ins IS NOT NULL THEN UPDATE public\.house_wallet/);
    expect(sql).toContain('tournament_matches'); expect(sql).toContain('virtual_sessions');
    expect(sql).toContain("has_role(auth.uid(), 'admin')");
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.settle_rummy_coins[^;]*FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.settle_rummy_coins[^;]*TO service_role/);
  });
  it('the fee formula in the SQL is the one in houseFee', () => {
    expect(sql).toContain('least(pot, (pot * (human_losers + human_winners) * fee_pct) / (human_losers * 100))');
    expect(sql).toContain('house_take := pot - share * human_winners');
  });
});
