import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { claimRound, debitChips, payPot } from './round-claim';

// A tiny in-memory stand-in for the round row: update ... where id and version match is atomic, like the real UPDATE.
function fakeRounds(startVersion = 0) {
  const row = { id: 'r1', version: startVersion };
  const admin = {
    from: () => ({
      update: (patch: { version: number }) => ({
        eq: (_c1: string, id: string) => ({
          eq: (_c2: string, v: number) => ({
            select: async () => { if (id === row.id && row.version === v) { row.version = patch.version; return { data: [{ id }], error: null }; } return { data: [], error: null }; },
          }),
        }),
      }),
    }),
  };
  return { row, admin };
}

describe('claimRound: two actions at the same time, only one applies', () => {
  it('both read version 0, both try to claim: exactly one wins', async () => {
    const { row, admin } = fakeRounds(0);
    const [a, b] = await Promise.all([claimRound(admin, 'r1', 0), claimRound(admin, 'r1', 0)]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(row.version).toBe(1);
  });
  it('ten at once: one winner, the version moves up by exactly one', async () => {
    const { row, admin } = fakeRounds(4);
    const results = await Promise.all(Array.from({ length: 10 }, () => claimRound(admin, 'r1', 4)));
    expect(results.filter(Boolean)).toHaveLength(1); expect(row.version).toBe(5);
  });
  it('a stale version never wins', async () => {
    const { admin } = fakeRounds(3);
    expect(await claimRound(admin, 'r1', 2)).toBe(false);
  });
  it('a database error while claiming is not swallowed', async () => {
    const admin = { from: () => ({ update: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: null, error: { code: '42703', message: 'no version column' } }) }) }) }) }) };
    await expect(claimRound(admin, 'r1', 0)).rejects.toThrow('no version column');
  });
});

describe('chip helpers', () => {
  it('pass the database answer through', async () => {
    const ok = { rpc: async () => ({ data: { ok: true, balance: 5 }, error: null }) };
    expect((await debitChips(ok, 'u', 10, 'd', 'r', 'ref')).ok).toBe(true);
    expect((await payPot({ rpc: async () => ({ data: { ok: true, paid: false }, error: null }) }, 'u', 'r', 10, 'd')).paid).toBe(false);
  });
  it('a missing function or any database error is not swallowed (no fallback any more)', async () => {
    const bad = { rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }) };
    await expect(debitChips(bad, 'u', 10, 'd', 'r', 'ref')).rejects.toThrow('Could not find');
    await expect(payPot(bad, 'u', 'r', 10, 'd')).rejects.toThrow('Could not find');
  });
});

describe('migration 0028 text (not applied; read as text)', () => {
  const code = readFileSync('drizzle/migrations/0028_teenpatti_locking.sql', 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  it('locks the player row, never goes below 0, and refuses a repeated reference', () => {
    expect(code).toContain('FROM public.tp_players WHERE id = p_user FOR UPDATE');
    expect(code).toContain("IF bal < p_amount THEN RETURN jsonb_build_object('ok', false, 'reason', 'insufficient'");
    expect(code).toContain('WHERE reference = p_ref');
    expect(code).toContain('CREATE UNIQUE INDEX IF NOT EXISTS tp_wallet_reference_unique');
  });
  it('the pot is paid once per round and player', () => {
    expect(code).toContain("ref text := 'win:' || p_round::text || ':' || p_user::text");
    expect(code).toContain('WHERE reference = ref');
  });
  it('only the server may call the two functions; rounds get a version', () => {
    expect(code).toContain('GRANT EXECUTE ON FUNCTION public.tp_debit_chips(uuid, bigint, text, uuid, text) TO service_role;');
    expect(code).toContain('GRANT EXECUTE ON FUNCTION public.tp_pay_pot(uuid, uuid, bigint, text) TO service_role;');
    expect(code).toContain('ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 0');
  });
});

describe('migration 0029 text (not applied; read as text)', () => {
  const code = readFileSync('drizzle/migrations/0029_teenpatti_daily_and_stats.sql', 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  it('the daily reward locks the row, keeps the 24 hour rule and has a unique daily reference', () => {
    expect(code).toContain('FROM public.tp_players WHERE id = uid FOR UPDATE');
    expect(code).toContain("interval '24 hours'");
    expect(code).toContain("'daily:' || uid::text || ':' || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD')");
  });
  it('round stats are counted once per round (guard table) and only the server may call them', () => {
    expect(code).toContain('CREATE TABLE IF NOT EXISTS public.tp_round_stats_done');
    expect(code).toContain('ON CONFLICT (round_id) DO NOTHING RETURNING round_id INTO first_time');
    expect(code).toContain('GRANT EXECUTE ON FUNCTION public.tp_record_round_stats(uuid) TO service_role;');
    expect(code).toContain('GRANT EXECUTE ON FUNCTION public.tp_claim_daily_reward(uuid, bigint[]) TO service_role;');
  });
  it('the payout no longer counts the win itself (the stats function does)', () => {
    const pay = code.slice(code.indexOf('FUNCTION public.tp_pay_pot'));
    expect(pay).not.toContain('games_won = games_won + 1');
  });
});
