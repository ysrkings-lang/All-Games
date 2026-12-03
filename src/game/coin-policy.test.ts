import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  coinQuote, validMatchCoins, matchmakingReady, canAffordTable, winnerPayout, validUtr,
  WELCOME_CREDIT, DAILY_REWARD, TOPUP_TO, topupAmount, welcomeCreditFor, TABLE_LEVELS, affordableLevels, defaultTableLevel, PREVIEW_TABLE_LEVEL,
} from './coin-policy';

describe('coin pricing', () => {
  it('prices 10,000 coins at ₹40', () => expect(coinQuote(10_000).totalPaise).toBe(4_000));
  it('has no discount at exactly 25,000', () => { expect(coinQuote(25_000).totalPaise).toBe(10_000); expect(coinQuote(25_000).discountPercent).toBe(0); });
  it('discounts purchases above 25,000 by 40%', () => { expect(coinQuote(26_000).totalPaise).toBe(6_240); expect(coinQuote(50_000).totalPaise).toBe(12_000); expect(coinQuote(50_000).discountPercent).toBe(40); });
  it('automatically prices a custom round quantity', () => expect(coinQuote(17_000).totalPaise).toBe(6_800));
  it('rejects fractional and nonround quantities', () => { expect(() => coinQuote(10_001)).toThrow(); expect(() => coinQuote(1000.5)).toThrow(); });
});

describe('welcome credit', () => {
  it('is exactly 100 coins (one wallet for all four games)', () => expect(WELCOME_CREDIT).toBe(100));
  it('is given once: the first time 100, a second time 0', () => {
    expect(welcomeCreditFor(false)).toBe(100);
    expect(welcomeCreditFor(true)).toBe(0);
  });
});

describe('table levels', () => {
  it('are every old level plus the new ones: 5, 10, 20, 25, 50, 100, 300, 400, 500, 1000, 2000, 3000, 4000, 5000, 10000, 20000, 50000', () => {
    expect([...TABLE_LEVELS]).toEqual([5, 10, 20, 25, 50, 100, 300, 400, 500, 1000, 2000, 3000, 4000, 5000, 10000, 20000, 50000]);
  });
  it('keeps every old level (nothing was taken away)', () => { for (const n of [25, 100, 500, 1000, 3000, 10000, 20000, 50000]) expect(TABLE_LEVELS).toContain(n as never); });
  it('adds 5, 10, 20, 50, 300, 400, 2000, 4000 and 5000', () => { for (const n of [5, 10, 20, 50, 300, 400, 2000, 4000, 5000]) expect(TABLE_LEVELS).toContain(n as never); });
  it('is sorted and has no duplicates', () => { const l = [...TABLE_LEVELS]; expect(l).toEqual([...l].sort((a, b) => a - b)); expect(new Set(l).size).toBe(l.length); });
  it('allows every level', () => { for (const n of TABLE_LEVELS) expect(validMatchCoins(n)).toBe(true); });
  it('rejects every other value (in-between, too big, negative, fractional, NaN)', () => {
    for (const n of [0, 1, 4, 6, 15, 24, 26, 49, 51, 99, 101, 200, 600, 999, 1500, 6000, 30_000, 51_000, 100_000, -100, 100.5, Number.NaN]) expect(validMatchCoins(n)).toBe(false);
  });
  it('lets a player with 600 coins join every level up to 500 but not 1000', () => {
    expect(canAffordTable(600, 5)).toBe(true);
    expect(canAffordTable(600, 500)).toBe(true);
    expect(canAffordTable(600, 1000)).toBe(false);
    expect(affordableLevels(600)).toEqual([5, 10, 20, 25, 50, 100, 300, 400, 500]);
  });
  it('needs the full level: 9,999 coins cannot sit at 10,000, exactly 10,000 can', () => {
    expect(canAffordTable(9_999, 10_000)).toBe(false);
    expect(canAffordTable(10_000, 10_000)).toBe(true);
  });
  it('never lets a balance sit at a value that is not a level', () => expect(canAffordTable(1_000_000, 200)).toBe(false));
  it('defaults to the highest level the player can afford', () => {
    expect(defaultTableLevel(600)).toBe(500);
    expect(defaultTableLevel(100)).toBe(100);
    expect(defaultTableLevel(60)).toBe(50);
    expect(defaultTableLevel(24)).toBe(20);
    expect(defaultTableLevel(2_999)).toBe(2000);
    expect(defaultTableLevel(60_000)).toBe(50_000);
  });
  it('defaults to the lowest level when no level is affordable, and to the preview level when signed out', () => {
    expect(defaultTableLevel(4)).toBe(5);
    expect(defaultTableLevel(0)).toBe(5);
    expect(defaultTableLevel(null)).toBe(PREVIEW_TABLE_LEVEL);
    expect(TABLE_LEVELS).toContain(PREVIEW_TABLE_LEVEL);
  });
  it('a new player (welcome credit 100) can sit at the 5, 10, 20, 25, 50 and 100 tables', () => { expect(affordableLevels(WELCOME_CREDIT)).toEqual([5, 10, 20, 25, 50, 100]); });
});

const OLD_LEVELS = [100, 500, 1000, 3000, 10000, 20000, 50000]; // migrations 0014 / 0019 are history: their own fixed list
const LEVELS_0027 = [25, 100, 500, 1000, 3000, 10000, 20000, 50000]; // migration 0027 is history too
describe('migration 0014 stays in step with the code (not applied yet, only read as text)', () => {
  const sql = readFileSync('drizzle/migrations/0014_welcome_credit_and_table_levels.sql', 'utf8');
  const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  const listAfter = (re: RegExp) => (re.exec(code)?.[1] ?? '').split(',').map((s) => Number(s.trim()));
  it('rooms rule lists the same levels as TABLE_LEVELS', () => {
    expect(listAfter(/match_coins IN \(([^)]*)\)/)).toEqual(OLD_LEVELS);
  });
  it('join_social_table checks the same levels', () => {
    // "(?<![a-z_])" so it reads the function's own "coins NOT IN (...)" and not "match_coins NOT IN (...)" used by step 2a.
    expect(listAfter(/(?<![a-z_])coins NOT IN \(([^)]*)\)/)).toEqual(OLD_LEVELS);
  });
  it('closes only open rooms that use a non-level amount, before the new rule is added', () => {
    const update = code.indexOf('UPDATE public.rooms SET status = \'finished\'');
    const rule = code.indexOf('ADD CONSTRAINT rooms_match_coins_check');
    expect(update).toBeGreaterThan(-1);
    expect(update).toBeLessThan(rule);
    expect(code).toMatch(/UPDATE public\.rooms SET status = 'finished'\s+WHERE match_coins NOT IN \(100, 500, 1000, 3000, 10000, 20000, 50000\) AND status IN \('waiting', 'playing'\);/);
    expect(listAfter(/UPDATE public\.rooms[\s\S]*?match_coins NOT IN \(([^)]*)\)/)).toEqual(OLD_LEVELS);
  });
  it('(history) migration 0014 gave 100, once, with the note "welcome credit"', () => {
    expect(code).toContain("VALUES (NEW.user_id, 100, 'welcome credit'");
    expect(code).toContain('ON CONFLICT (reference) DO NOTHING');
    expect(code).toContain('coins = coins + 100');
  });
  it('does not touch any wallet or existing ledger row', () => {
    expect(code).not.toMatch(/UPDATE public\.wallets\s+SET coins = coins \+ \d+;\s*$/m); // only inside the welcome function, never a bare statement
    expect(code).not.toMatch(/DELETE FROM public\.(wallets|coin_ledger)/i);
    expect(code).not.toMatch(/UPDATE public\.coin_ledger/i);
  });
});

describe('match policies', () => {
  it('waits 20 seconds before bot fallback', () => { expect(matchmakingReady(1,2,19_999)).toBe(false); expect(matchmakingReady(1,2,20_000)).toBe(true); });
  it('starts immediately when real opponents fill the table', () => expect(matchmakingReady(2,2,1)).toBe(true));
});

describe('old coin helpers that are still in the code (not used by the app)', () => {
  it('winner of a 4-player 20,000 table receives 60,000', () => expect(winnerPayout(20_000, 3)).toBe(60_000));
  it('accepts only 12-digit UPI references', () => { expect(validUtr('123456789012')).toBe(true); expect(validUtr('12345')).toBe(false); });
});

describe('migration 0027 (25-coin table + win/lose settlement; not applied, only read as text)', () => {
  const sql = readFileSync('drizzle/migrations/0027_coin_win_lose.sql', 'utf8');
  const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  const listAfter = (re: RegExp) => (re.exec(code)?.[1] ?? '').split(',').map((s) => Number(s.trim()));
  it('(history) rooms rule and join_social_table list the levels of that time', () => {
    expect(listAfter(/match_coins IN \(([^)]*)\)/)).toEqual(LEVELS_0027);
    expect(listAfter(/(?<![a-z_])coins NOT IN \(([^)]*)\)/)).toEqual(LEVELS_0027);
  });
  it('settle_rummy_coins is service_role only and uses unique ledger references', () => {
    expect(code).toContain('REVOKE ALL ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer) FROM PUBLIC, anon, authenticated;');
    expect(code).toContain('GRANT EXECUTE ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer) TO service_role;');
    expect(code).toContain("'rummy-loss:' || rid::text");
    expect(code).toContain("'rummy-win:' || rid::text");
    expect(code).toContain('ON CONFLICT (reference) DO NOTHING');
    expect(code).toContain('FOR UPDATE');
  });
});

describe('migration 0032 (one wallet; not applied, read as text)', () => {
  const code = readFileSync('drizzle/migrations/0032_one_wallet.sql', 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  it('gives new accounts exactly WELCOME_CREDIT, once', () => {
    expect(code).toContain(`VALUES (NEW.user_id, ${WELCOME_CREDIT}, 'welcome credit'`);
    expect(code).toContain(`coins = coins + ${WELCOME_CREDIT}`);
    expect(code).toContain('ON CONFLICT (reference) DO NOTHING');
  });
  it('the fresh start is guarded by a unique ledger reference and keeps the old balances', () => {
    expect(code).toContain("'reset:' || w.user_id::text");
    expect(code).toContain('CREATE TABLE IF NOT EXISTS public.wallet_reset_0032');
    expect(code).toContain(`UPDATE public.wallets SET coins = ${WELCOME_CREDIT}, locked_paid_coins = locked_paid_coins + lock_amt`);
  });
  it('game_coin_move locks the wallet, never goes below 0, runs a reference once, and is server-only', () => {
    expect(code).toContain('SELECT coins INTO bal FROM public.wallets WHERE user_id = uid FOR UPDATE');
    expect(code).toContain("IF bal + delta < 0 THEN RETURN jsonb_build_object('ok', false, 'reason', 'insufficient'");
    expect(code).toContain('WHERE reference = ref');
    expect(code).toContain('REVOKE ALL ON FUNCTION public.game_coin_move(uuid, bigint, text, text, text) FROM PUBLIC, anon, authenticated;');
    expect(code).toContain('GRANT EXECUTE ON FUNCTION public.game_coin_move(uuid, bigint, text, text, text) TO service_role;');
  });
  it('the three games no longer touch their own wallets: they call game_coin_move', () => {
    expect(code).not.toContain('UPDATE av_wallets');
    expect(code).not.toContain('UPDATE rl_wallets SET available_coins');
    expect(code).not.toContain('UPDATE public.tp_players SET chips');
    for (const ref of ["'av-bet:'", "'av-win:'", "'av-refund:'", "'rl-bet:'", "'rl-win:'", "'tp:' || p_ref", "'tp:' || ref"]) expect(code).toContain(ref);
  });
  it('one welcome only: the per-game welcome grants are gone', () => {
    expect(code).not.toContain("'demo_credit'");
    expect(code).not.toContain("'registration_bonus'");
    expect(code).toContain('Free coins are in your main wallet now');
  });
  it('is safe to run again on top of the first 10,000-coin version: balances go to the welcome, paid coins are never locked twice', () => {
    expect(code).toContain("CONTINUE WHEN EXISTS (SELECT 1 FROM public.coin_ledger WHERE reference = 'reset:' || w.user_id::text)");
    expect(code).toContain("earlier := EXISTS (SELECT 1 FROM public.coin_ledger WHERE reference = 'onewallet:reset:' || w.user_id::text)");
    expect(code).toContain('IF earlier AND w.coins <> 10000 THEN CONTINUE; END IF;');
    // the paid-coin lock happens only in the branch for wallets that were never reset
    const afterEarlier = code.slice(code.indexOf('IF earlier THEN'));
    expect(afterEarlier.indexOf('locked_paid_coins = locked_paid_coins + lock_amt')).toBeGreaterThan(afterEarlier.indexOf('ELSE'));
    expect(code).toContain('DROP POLICY IF EXISTS wallet_reset_0032_admin_read');
    expect(code).toContain('DROP TRIGGER IF EXISTS wallet_reset_0032_immutable');
  });
  it('the old balances are saved in a snapshot nobody can change or delete', () => {
    expect(code).toContain('CREATE TRIGGER wallet_reset_0032_immutable BEFORE UPDATE OR DELETE ON public.wallet_reset_0032');
    expect(code).toContain('old_teenpatti, old_aviator, old_roulette');
    expect(code).not.toMatch(/DELETE FROM public\.(wallets|coin_ledger)/); // the reset deletes nothing
  });
  it('one shared daily reward and an empty-wallet top-up, each with a unique reference per UTC day', () => {
    expect(code).toContain("'daily:' || uid::text || ':' || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD')");
    expect(code).toContain("'topup:' || uid::text || ':' || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD')");
    expect(code).toContain(`reward constant integer := ${DAILY_REWARD}`);
    expect(code).toContain(`topup_to constant integer := ${TOPUP_TO}`);
    expect(code).toContain("IF bal >= topup_to THEN RAISE EXCEPTION 'The free top-up is only for a balance below 100'");
    expect(code).toContain('add_coins := topup_to - bal;');
  });
  it('paid coins can only leave locked_paid_coins through an audited admin function', () => {
    expect(code).toContain('ADD COLUMN IF NOT EXISTS locked_paid_coins integer NOT NULL DEFAULT 0 CHECK (locked_paid_coins >= 0)');
    expect(code).toContain("INSERT INTO public.admin_audit (admin_id, action, details)");
    expect(code).toContain('GRANT EXECUTE ON FUNCTION public.release_locked_paid_coins(uuid, uuid, integer, text, text) TO service_role;');
  });
});

describe('free top-up (topupAmount)', () => {
  it('60 coins -> topped up to 100 (+40)', () => expect(topupAmount(60)).toBe(40));
  it('0 coins -> +100', () => expect(topupAmount(0)).toBe(100));
  it('100 coins (or more) -> no top-up', () => { expect(topupAmount(100)).toBe(0); expect(topupAmount(5000)).toBe(0); });
  it('99 -> +1; garbage -> 0', () => { expect(topupAmount(99)).toBe(1); expect(topupAmount(-5)).toBe(0); expect(topupAmount(Number.NaN)).toBe(0); });
  it('twice in a day pays once: the reference is the same for the whole UTC day', () => {
    // the database builds 'topup:<uid>:<yyyy-mm-dd>'; the same text twice is a duplicate and changes nothing
    const ref = (uid: string, d: Date) => `topup:${uid}:${d.toISOString().slice(0, 10)}`;
    expect(ref('u1', new Date('2026-12-02T01:00:00Z'))).toBe(ref('u1', new Date('2026-12-02T23:59:00Z')));
    expect(ref('u1', new Date('2026-12-02T23:59:00Z'))).not.toBe(ref('u1', new Date('2026-12-03T00:01:00Z')));
  });
});

describe('migration 0034 (Rummy coins move only between real people; not applied, read as text)', () => {
  const code = readFileSync('drizzle/migrations/0034_rummy_coins_real_players_only.sql', 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  it('a computer winner means nothing is charged', () => {
    expect(code).toContain('IF human_winners = 0 THEN RETURN \'{}\'::jsonb; END IF;');
  });
  it('computers do not pay into the pot: it is exactly what people paid, shared by the winning people', () => {
    expect(code).not.toContain('bot_losers');
    expect(code).toContain("SELECT coalesce(-sum(amount), 0) INTO pot FROM public.coin_ledger WHERE reference LIKE 'rummy-loss:'");
    expect(code).toContain('share := pot / human_winners;');
  });
  it('keeps the locks, the unique references and the server-only grant', () => {
    expect(code).toContain('FOR UPDATE');
    expect(code).toContain('ON CONFLICT (reference) DO NOTHING');
    expect(code).toContain('GRANT EXECUTE ON FUNCTION public.settle_rummy_coins(uuid, integer[], integer, integer[]) TO service_role;');
  });
  it('a person who drops pays a flat 20 (never more than the level), and the old 3-argument function is dropped first', () => {
    expect(code).toContain('DROP FUNCTION IF EXISTS public.settle_rummy_coins(uuid, integer[], integer);');
    expect(code).toContain("dropped_seats integer[] DEFAULT '{}'");
    expect(code).toContain('CASE WHEN rec.seat = ANY (dropped_seats) THEN least(20, lvl) ELSE lvl END');
  });
});

const GROUP_OUTSIDE_FN = (code: string) => code.replace(/CREATE OR REPLACE FUNCTION[\s\S]*?END \$function\$;/g, '');
const LEVELS_0039 = [5, 10, 20, 25, 50, 100, 500, 1000, 3000, 10000, 20000, 50000];
for (const [file, label, expected, previous] of [
  ['0039_table_levels.sql', 'migration 0039 (APPLIED: adds the 5, 10, 20, 50 tables to the old levels)', LEVELS_0039, [25, 100, 500, 1000, 3000, 10000, 20000, 50000]],
  ['0040_more_table_levels.sql', 'migration 0040 (adds the 300, 400, 2000, 4000, 5000 tables; not applied, only read as text)', [...TABLE_LEVELS] as number[], LEVELS_0039],
] as const) {
  describe(label, () => {
    const sql = readFileSync(`drizzle/migrations/${file}`, 'utf8');
    const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    const listAfter = (re: RegExp) => (re.exec(code)?.[1] ?? '').split(',').map((x) => Number(x.trim()));
    it('join_social_table and the rooms rule list the same levels', () => {
      expect(listAfter(/(?<![a-z_])coins NOT IN \(([^)]*)\)/)).toEqual([...expected]);
      expect(listAfter(/CHECK \(match_coins IN \(([^)]*)\)\)/)).toEqual([...expected]);
    });
    it('keeps every level of the migration before it and only adds', () => {
      for (const n of previous) expect(expected).toContain(n);
      expect(expected.length).toBeGreaterThan(previous.length);
    });
    it('is the 0027 join function with ONLY the level list changed', () => {
      const old = readFileSync('drizzle/migrations/0027_coin_win_lose.sql', 'utf8');
      const grab = (t: string) => t.slice(t.indexOf('CREATE OR REPLACE FUNCTION public.join_social_table'), t.indexOf('END $function$;') + 15).replace(/coins NOT IN \([^)]*\)/, 'coins NOT IN (LEVELS)');
      expect(grab(sql)).toBe(grab(old));
    });
    it('closes, deletes and updates nothing by itself: safe while people are playing', () => {
      const outside = GROUP_OUTSIDE_FN(code);
      expect(outside).not.toMatch(/UPDATE public\./i); expect(outside).not.toMatch(/DELETE FROM/i); expect(outside).not.toMatch(/DROP TABLE|TRUNCATE/i);
      expect(outside).toMatch(/ALTER TABLE public\.rooms ADD CONSTRAINT rooms_match_coins_check/);
    });
  });
}
it('the newest migration lists exactly TABLE_LEVELS (the code and the database rule cannot drift apart)', () => {
  const sql = readFileSync('drizzle/migrations/0040_more_table_levels.sql', 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  expect((/CHECK \(match_coins IN \(([^)]*)\)\)/.exec(sql)?.[1] ?? '').split(',').map((x) => Number(x.trim()))).toEqual([...TABLE_LEVELS]);
});
