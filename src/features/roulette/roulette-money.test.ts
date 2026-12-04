// Roulette MONEY logic, tested against the REAL SQL of the migrations in a throw-away PostgreSQL 17 (never the live database).
// The SQL decides the winning number (rl_uniform_number inside rl_lock_spin), the payout of every bet, and moves the coins (game_coin_move).
// The TypeScript engine (roulette-engine.ts) is only used to show/verify results in the browser; here it is the independent second opinion.
// If the temporary PostgreSQL cannot start, these tests FAIL (they never skip).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { startPg } from '@/test/embedded-pg';
import { deriveWinningNumberFromSeeds, evaluateBet, type RouletteBetInput, type RouletteBetType } from './roulette-engine';

const MIG = join(process.cwd(), 'drizzle', 'migrations');
const read = (f: string) => readFileSync(join(MIG, f), 'utf8');

/** One `CREATE OR REPLACE FUNCTION public.<name>(` statement of a migration, up to its closing dollar tag. */
function fn(file: string, name: string): string {
  const src = read(file);
  const start = src.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (start < 0) throw new Error(`${name} not found in ${file}`);
  const tag = /\$[A-Za-z_]*\$/.exec(src.slice(start))![0];
  const open = src.indexOf(tag, start);
  const close = src.indexOf(tag, open + tag.length);
  return src.slice(start, close + tag.length) + ';';
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

type Bet = { betType: RouletteBetType; numbers: number[]; stake: number; betLabel?: string };

/** Every bet type with a valid selection, a number that wins it and one that loses it, and the payout of the standard European table (profit per 1 staked). */
const TABLE: { type: RouletteBetType; numbers: number[]; win: number; lose: number; standard: number }[] = [
  { type: 'straight', numbers: [17], win: 17, lose: 18, standard: 35 },
  { type: 'split', numbers: [17, 18], win: 18, lose: 20, standard: 17 },
  { type: 'street', numbers: [1, 2, 3], win: 2, lose: 4, standard: 11 },
  { type: 'corner', numbers: [1, 2, 4, 5], win: 5, lose: 6, standard: 8 },
  { type: 'six_line', numbers: [1, 2, 3, 4, 5, 6], win: 4, lose: 7, standard: 5 },
  { type: 'dozen_1', numbers: [], win: 7, lose: 20, standard: 2 },
  { type: 'dozen_2', numbers: [], win: 20, lose: 7, standard: 2 },
  { type: 'dozen_3', numbers: [], win: 30, lose: 7, standard: 2 },
  { type: 'column_1', numbers: [], win: 4, lose: 5, standard: 2 },
  { type: 'column_2', numbers: [], win: 5, lose: 6, standard: 2 },
  { type: 'column_3', numbers: [], win: 6, lose: 4, standard: 2 },
  { type: 'red', numbers: [], win: 1, lose: 2, standard: 1 },
  { type: 'black', numbers: [], win: 2, lose: 1, standard: 1 },
  { type: 'odd', numbers: [], win: 3, lose: 4, standard: 1 },
  { type: 'even', numbers: [], win: 4, lose: 3, standard: 1 },
  { type: 'low', numbers: [], win: 10, lose: 30, standard: 1 },
  { type: 'high', numbers: [], win: 30, lose: 10, standard: 1 },
];

describe('Roulette money logic (real SQL in a temporary PostgreSQL)', () => {
  let pg: any; let c: any; let dbDir = ''; let uidSeq = 0; let keySeq = 0; let minBet = 1; let maxBet = 5000;

  const q = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows as any[];
  const as = (uid: string | null) => q(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  async function newUser(coins: number) {
    const id = `00000000-0000-4000-8000-${String(++uidSeq).padStart(12, '0')}`;
    await q(`insert into auth.users(id, email_confirmed_at) values ($1, now())`, [id]);
    await q(`insert into public.profiles(id, display_name) values ($1, $2)`, [id, `Tester${uidSeq}`]);
    await q(`insert into public.wallets(user_id, coins) values ($1, $2)`, [id, coins]);
    await as(id); await q(`select rl_ensure_player()`);
    return id;
  }
  const coins = async (uid: string) => Number((await q(`select coins from public.wallets where user_id = $1`, [uid]))[0].coins);
  const openSession = async (uid: string) => { await as(uid); return (await q(`select rl_open_session() as s`))[0].s as { id: string; seedHash: string; closesAt: string; serverTime: string }; };
  const toJson = (bets: Bet[]) => JSON.stringify(bets.map((b) => ({ betLabel: 'test', ...b })));
  const lock = async (uid: string, sessionId: string, bets: Bet[], client = 'client-seed-for-tests', key = `key-${++keySeq}-abcdefgh`) => {
    await as(uid); return (await q(`select rl_lock_spin($1, $2::jsonb, $3, $4) as r`, [sessionId, toJson(bets), client, key]))[0].r as any;
  };
  /** Gives the session a known secret seed (and its matching hash) for which the REAL rl_uniform_number gives `want` with this client seed. */
  async function seedFor(sessionId: string, client: string, want: number) {
    const [s] = await q(`select (extract(epoch from opened_at) * 1000)::bigint as nonce from rl_sessions where id = $1`, [sessionId]);
    const found = await q(`select i from generate_series(1, 20000) i where rl_uniform_number('fixture-' || $1 || '-' || i, $2, $3::bigint) = $4 limit 1`, [sessionId, client, s.nonce, want]);
    if (!found.length) throw new Error('no fixture seed');
    const seed = `fixture-${sessionId}-${found[0].i}`;
    await q(`update rl_sessions set server_seed = $2, server_seed_hash = $3 where id = $1`, [sessionId, seed, sha(seed)]);
    return { seed, nonce: Number(s.nonce) };
  }
  /** The spin ends: the spin time is moved into the past (the guard allows that for a round that is not completed), then the real settlement runs. */
  async function finish(uid: string, roundId: string) {
    await q(`update rl_rounds set spin_ends_at = now() - interval '1 second' where id = $1`, [roundId]);
    await as(uid); await q(`select rl_settle_due()`);
  }
  /** A whole round with a known winning number: open, force the seed, lock, finish. */
  async function play(uid: string, bets: Bet[], win: number, client = 'client-seed-for-tests') {
    const s = await openSession(uid);
    const { seed, nonce } = await seedFor(s.id, client, win);
    const r = await lock(uid, s.id, bets, client);
    await finish(uid, r.round.id);
    return { s, r, seed, nonce };
  }
  const stakeSum = (bets: Bet[]) => bets.reduce((a, b) => a + b.stake, 0);

  beforeAll(async () => {
    dbDir = join(tmpdir(), `jsk-rl-money-${Date.now()}`);
    ({ pg, c } = await startPg(dbDir, 54832));
    // minimal stand-ins for the Supabase parts the Roulette SQL relies on
    await q(`
      create role anon nologin; create role authenticated nologin; create role service_role nologin;
      create schema extensions; create extension pgcrypto with schema extensions; create schema auth;
      create table auth.users (id uuid primary key, email_confirmed_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create function auth.role() returns text language sql stable as $$ select 'service_role' $$;
      create function public.has_role(u uuid, r text) returns boolean language sql stable as $$ select false $$;
      create table public.profiles (id uuid primary key references auth.users(id), display_name text);
      create table public.wallets (user_id uuid primary key references auth.users(id), coins integer not null default 0 check (coins >= 0));
      create table public.coin_ledger (id uuid primary key default gen_random_uuid(), user_id uuid not null, amount integer not null, reason text, reference text unique not null, created_at timestamptz not null default now());
    `);
    await q(read('0026_roulette.sql'));                                              // tables, rl_uniform_number, rl_bet_numbers, guards, first versions
    await q(fn('0032_one_wallet.sql', 'game_coin_move'));
    for (const f of ['rl_lock_spin', 'rl_settle_due', 'rl_settle_user', 'rl_ensure_player']) await q(fn('0032_one_wallet.sql', f)); // the one-wallet versions that are live
    await q(fn('0030_worker_access.sql', 'rl_settle_all_due'));
    // MUTATION CHECK switch (temporary experiments only): RL_MUTATE=<name> installs a deliberately broken COPY of one function in this throw-away database.
    const mutate = process.env['RL_MUTATE'];
    const swap = async (file: string, name: string, from: string | RegExp, to: string) => { const src = fn(file, name); const out = src.replace(from, to); if (out === src) throw new Error(`mutation did not apply to ${name}`); await q(out); };
    if (mutate === 'straight-36') await swap('0032_one_wallet.sql', 'rl_lock_spin', "WHEN 'straight' THEN 35", "WHEN 'straight' THEN 36");
    if (mutate === 'modulo-bias') await swap('0026_roulette.sql', 'rl_uniform_number', "IF v_value<4294967289 THEN RETURN (v_value%37)::int; END IF;", "RETURN (get_byte(v_digest,0)%37)::int;");
    if (mutate === 'settle-twice') {
      // every guard that stops a second settlement is taken away in this copy: the status filter, the immutable-round trigger, the one-row-per-round keys and the idempotent coin reference
      await q(`drop trigger roulette_round_immutable on public.rl_rounds; alter table public.rl_settlements drop constraint rl_settlements_pkey; alter table public.rl_results drop constraint rl_results_pkey; alter table public.rl_transactions drop constraint rl_transactions_idempotency_key_key`);
      // and the coin reference of the win is made different on every call, so the wallet's own once-only key does not help either
      for (const f of ['rl_settle_due', 'rl_settle_user']) {
        const src = fn('0032_one_wallet.sql', f);
        const out = src.replace("status='spinning' AND spin_ends_at<=now()", "status IN ('spinning','completed') AND spin_ends_at<=now()").replace("'rl-win:'||r.id::text", "'rl-win:'||r.id::text||clock_timestamp()::text");
        if (out === src) throw new Error('mutation did not apply');
        await q(out);
      }
    }
    const [cfg] = await q(`select min_bet, max_bet from rl_config where id = 1`); minBet = Number(cfg.min_bet); maxBet = Number(cfg.max_bet);
  }, 180_000);

  afterAll(async () => {
    try { await c?.end(); } catch { /* ignore */ }
    try { await pg?.stop(); } catch { /* ignore */ }
    try { rmSync(dbDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }, 60_000);

  // ---------------------------------------------------------------- 1. payout per bet type
  it('1. every bet type: a winning bet of 100 pays stake + stake x odds, a losing bet pays 0, and the odds are the standard European table', async () => {
    const wheel0 = (await q(`select count(*) n from generate_series(0, 36)`))[0].n; expect(Number(wheel0)).toBe(37);        // European: 37 pockets, a single 0
    for (const t of TABLE) {
      const bet: Bet = { betType: t.type, numbers: t.numbers, stake: 100 };
      const win = await newUser(1000); const w = await play(win, [bet], t.win);
      const [wb] = await q(`select * from rl_bets where round_id = $1`, [w.r.round.id]);
      expect([t.type, Number(wb.payout_multiplier), Number(wb.payout), wb.status]).toEqual([t.type, t.standard, 100 + 100 * t.standard, 'won']);
      expect([t.type, await coins(win)]).toEqual([t.type, 900 + 100 + 100 * t.standard]);
      const lose = await newUser(1000); const l = await play(lose, [bet], t.lose);
      const [lb] = await q(`select * from rl_bets where round_id = $1`, [l.r.round.id]);
      expect([t.type, Number(lb.payout), lb.status]).toEqual([t.type, 0, 'lost']);
      expect([t.type, await coins(lose)]).toEqual([t.type, 900]);
    }
  }, 120_000);

  it('1b. on 0 every outside bet (red, black, odd, even, low, high, dozens, columns) loses (no half-back rule), a straight on 0 pays 35 to 1', async () => {
    for (const t of TABLE.filter((x) => x.numbers.length === 0)) {
      const u = await newUser(1000); const r = await play(u, [{ betType: t.type, numbers: [], stake: 100 }], 0);
      expect([t.type, r.r.winningNumber, await coins(u)]).toEqual([t.type, 0, 900]);
    }
    const u = await newUser(1000); const r = await play(u, [{ betType: 'straight', numbers: [0], stake: 100 }], 0);
    expect([r.r.winningColor, await coins(u)]).toEqual(['green', 900 + 3600]);
  }, 120_000);

  // ---------------------------------------------------------------- 2. SQL and TypeScript agree
  it('2. rl_uniform_number == deriveWinningNumberFromSeeds for 1000 fixed seeds', async () => {
    const rows = await q(`select i, rl_uniform_number('server-seed-' || i, 'client-' || (i % 13), (1700000000000 + i * 7919)::bigint) as n from generate_series(1, 1000) i order by i`);
    const mine: number[] = [];
    for (const r of rows) mine.push(await deriveWinningNumberFromSeeds(`server-seed-${r.i}`, `client-${Number(r.i) % 13}`, 1700000000000 + Number(r.i) * 7919));
    expect(rows.map((r) => Number(r.n))).toEqual(mine);
    expect(new Set(mine).size).toBeGreaterThan(30);                                  // not a constant
  }, 120_000);

  it('2b. the whole path agrees: for each winning number 0-36 one spin with all 17 bet types: SQL winning number == TS number, and every SQL bet payout == evaluateBet', async () => {
    for (let win = 0; win <= 36; win++) {
      const u = await newUser(100000);
      const bets: Bet[] = TABLE.map((t) => ({ betType: t.type, numbers: t.numbers, stake: 10 }));
      const { r, seed, nonce } = await play(u, bets, win, 'agree-client');
      expect(r.winningNumber).toBe(win);
      expect(await deriveWinningNumberFromSeeds(seed, 'agree-client', nonce)).toBe(win);
      const rows = await q(`select bet_type, numbers, stake, payout from rl_bets where round_id = $1`, [r.round.id]);
      expect(rows.length).toBe(17);
      let sum = 0;
      for (const row of rows) {
        const t = TABLE.find((x) => x.type === row.bet_type)!;
        const numbers = t.numbers.length ? t.numbers : row.numbers;                  // outside bets: the cover list SQL computed; TS computes its own
        const ts = evaluateBet({ betType: row.bet_type, betLabel: 'x', numbers, stake: Number(row.stake) } as RouletteBetInput, win);
        expect([win, row.bet_type, Number(row.payout)]).toEqual([win, row.bet_type, ts.payout]);
        sum += ts.payout;
      }
      expect(Number(r.totalPayout)).toBe(sum);
      expect(await coins(u)).toBe(100000 - 170 + sum);
    }
  }, 300_000);

  // ---------------------------------------------------------------- 3. fairness
  it('3. all of 0-36 are reachable, 37000 seeded spins pass chi-square (df 36, p > 0.001), and the rejection threshold is a whole multiple of 37 (no modulo bias)', async () => {
    const rows = await q(`select rl_uniform_number('chi-' || i, 'c', i::bigint) as n from generate_series(1, 37000) i`);
    const count = new Array(37).fill(0); for (const r of rows) count[Number(r.n)]++;
    expect(count.every((x) => x > 0)).toBe(true);                                    // every pocket 0..36 happens
    const expected = 37000 / 37; const chi = count.reduce((a, o) => a + (o - expected) ** 2 / expected, 0);
    expect(chi).toBeLessThan(67.99);                                                 // chi-square critical value, 36 degrees of freedom, p = 0.001
    const def = (await q(`select pg_get_functiondef('public.rl_uniform_number(text,text,bigint)'::regprocedure) as d`))[0].d as string;
    const limit = Number(/v_value\s*<\s*(\d+)/.exec(def)?.[1]);
    expect(limit % 37).toBe(0);                                                      // values below the limit map evenly onto 37 pockets
    expect(2 ** 32 - limit).toBeLessThan(37);                                        // and (almost) no value is thrown away
  }, 120_000);

  // ---------------------------------------------------------------- 4. result hidden, bets lock, hash first
  it('4. before bets lock there is no result anywhere; the published hash is the hash of the seed and is the one on the round; the seed is not readable by players', async () => {
    const u = await newUser(1000);
    const s = await openSession(u);
    expect(Object.keys(s).sort()).toEqual(['closesAt', 'id', 'seedHash', 'serverTime']);                       // nothing but the hash is handed out
    expect(Number((await q(`select count(*) n from rl_rounds where user_id = $1`, [u]))[0].n)).toBe(0);         // no round, so no winning number exists yet
    expect(Number((await q(`select count(*) n from rl_results x join rl_rounds r on r.id = x.round_id where r.user_id = $1`, [u]))[0].n)).toBe(0);
    const [row] = await q(`select server_seed, server_seed_hash from rl_sessions where id = $1`, [s.id]);
    expect(s.seedHash).toBe(row.server_seed_hash); expect(sha(row.server_seed)).toBe(s.seedHash);
    await q(`set role authenticated`);
    await expect(q(`select server_seed from rl_sessions`)).rejects.toThrow(/permission denied/);                // players cannot read the secret seed
    await q(`reset role`);
    const r = await lock(u, s.id, [{ betType: 'red', numbers: [], stake: 10 }]);
    expect(r.round.server_seed_hash).toBe(s.seedHash);                                                          // the hash shown first is the one of the spin
    expect(r.winningNumber).toBe(await deriveWinningNumberFromSeeds(row.server_seed, 'client-seed-for-tests', Number(r.round.nonce)));
  }, 60_000);

  it('4b. a bet after the lock (same session) is refused, a bet after the betting time is refused, and nothing is paid before the spin ends', async () => {
    const u = await newUser(1000);
    const s = await openSession(u);
    const r = await lock(u, s.id, [{ betType: 'red', numbers: [], stake: 100 }]);
    await expect(lock(u, s.id, [{ betType: 'black', numbers: [], stake: 100 }])).rejects.toThrow(/Betting has closed/);
    expect(await coins(u)).toBe(900);
    await as(u); await q(`select rl_settle_due()`); await q(`select rl_settle_due()`);                          // spin not over yet
    expect(await coins(u)).toBe(900);
    expect((await q(`select status from rl_rounds where id = $1`, [r.round.id]))[0].status).toBe('spinning');
    const u2 = await newUser(1000); const s2 = await openSession(u2);
    await q(`update rl_sessions set closes_at = now() - interval '1 second' where id = $1`, [s2.id]);
    await expect(lock(u2, s2.id, [{ betType: 'red', numbers: [], stake: 100 }])).rejects.toThrow(/Betting has closed/);
    expect(await coins(u2)).toBe(1000);
    expect(Number((await q(`select count(*) n from rl_rounds where user_id = $1`, [u2]))[0].n)).toBe(0);
  }, 60_000);

  // ---------------------------------------------------------------- 5. coins, once, invalid bets
  it('5. coins are conserved (wallet change = payout - stake = ledger sum), settlement runs once however often it is called, and a repeated request key does not charge twice', async () => {
    const u = await newUser(1000);
    const bets: Bet[] = [{ betType: 'straight', numbers: [17], stake: 20 }, { betType: 'red', numbers: [], stake: 30 }, { betType: 'dozen_2', numbers: [], stake: 50 }];
    const s = await openSession(u); await seedFor(s.id, 'client-seed-for-tests', 17);
    const r = await lock(u, s.id, bets, 'client-seed-for-tests', 'same-key-123456');
    expect(await coins(u)).toBe(900);
    const again = await lock(u, s.id, bets, 'client-seed-for-tests', 'same-key-123456');                         // network retry with the same key
    expect(again.round.id).toBe(r.round.id); expect(await coins(u)).toBe(900);
    expect(Number((await q(`select count(*) n from rl_rounds where user_id = $1`, [u]))[0].n)).toBe(1);
    const payout = 20 * 36 + 0 + 50 * 3;                                      // 17 is black: straight wins, red loses, dozen_2 (13-24) wins
    await finish(u, r.round.id);
    for (let i = 0; i < 3; i++) { await as(u); await q(`select rl_settle_due()`); await q(`select rl_settle_user($1)`, [u]); await q(`select rl_settle_all_due()`); }
    expect(await coins(u)).toBe(1000 - 100 + payout);
    const ledger = await q(`select reference, amount from coin_ledger where user_id = $1 order by reference`, [u]);
    expect(ledger.reduce((a, x) => a + Number(x.amount), 0)).toBe(payout - 100);
    expect(ledger.map((x) => x.reference.split(':')[0]).sort()).toEqual(['rl-bet', 'rl-win']);                   // one bet debit, one win credit
    expect(Number((await q(`select count(*) n from rl_settlements where round_id = $1`, [r.round.id]))[0].n)).toBe(1);
    expect((await q(`select status from rl_rounds where id = $1`, [r.round.id]))[0].status).toBe('completed');
  }, 60_000);

  it('5b. a player cannot bet more coins than they have, and the wallet never goes below 0', async () => {
    const u = await newUser(50); const s = await openSession(u);
    await expect(lock(u, s.id, [{ betType: 'red', numbers: [], stake: 100 }])).rejects.toThrow(/Insufficient coins/);
    expect(await coins(u)).toBe(50);
    const two: Bet[] = [{ betType: 'red', numbers: [], stake: 30 }, { betType: 'black', numbers: [], stake: 30 }];
    await expect(lock(u, s.id, two)).rejects.toThrow(/Insufficient coins/);
    expect(await coins(u)).toBe(50);
    expect(Number((await q(`select count(*) n from rl_rounds where user_id = $1`, [u]))[0].n)).toBe(0);
    expect(Number((await q(`select count(*) n from coin_ledger where user_id = $1`, [u]))[0].n)).toBe(0);
    // exactly the balance is allowed, and ends at 0 (not below)
    const ok = await lock(u, s.id, [{ betType: 'red', numbers: [], stake: 50 }]);
    expect(await coins(u)).toBe(0); expect(ok.round.status).toBe('spinning');
  }, 60_000);

  it('5c. invalid bets are refused and cost nothing: wrong geometry, 0 or negative or too large stake, unknown type, too many or no bets', async () => {
    const u = await newUser(100000); const s = await openSession(u);
    const bad: [string, Bet[]][] = [
      ['straight 37', [{ betType: 'straight', numbers: [37], stake: 10 }]],
      ['straight -1', [{ betType: 'straight', numbers: [-1], stake: 10 }]],
      ['straight two numbers', [{ betType: 'straight', numbers: [1, 2], stake: 10 }]],
      ['straight repeated number', [{ betType: 'straight', numbers: [5, 5], stake: 10 }]],
      ['split not neighbours', [{ betType: 'split', numbers: [1, 5], stake: 10 }]],
      ['split across a row end', [{ betType: 'split', numbers: [3, 4], stake: 10 }]],
      ['street not aligned', [{ betType: 'street', numbers: [2, 3, 4], stake: 10 }]],
      ['corner of 1,2,3,4', [{ betType: 'corner', numbers: [1, 2, 3, 4], stake: 10 }]],
      ['six line not aligned', [{ betType: 'six_line', numbers: [1, 2, 3, 4, 5, 7], stake: 10 }]],
      ['unknown type', [{ betType: 'banana' as any, numbers: [], stake: 10 }]],
      ['stake 0', [{ betType: 'red', numbers: [], stake: 0 }]],
      ['stake negative', [{ betType: 'red', numbers: [], stake: -10 }]],
      ['stake above the table maximum', [{ betType: 'red', numbers: [], stake: maxBet + 1 }]],
      ['no bets', []],
      ['41 bets', Array.from({ length: 41 }, () => ({ betType: 'red' as const, numbers: [], stake: minBet }))],
    ];
    for (const [name, bets] of bad) {
      let refused = false; try { await lock(u, s.id, bets); } catch { refused = true; }
      expect([name, refused]).toEqual([name, true]);
    }
    expect(await coins(u)).toBe(100000);
    expect(Number((await q(`select count(*) n from rl_rounds where user_id = $1`, [u]))[0].n)).toBe(0);
    // and the valid shapes of the same families are accepted (so the refusals above are about the geometry, not about the helper)
    const good = await lock(u, s.id, [{ betType: 'split', numbers: [0, 2], stake: 10 }, { betType: 'street', numbers: [0, 1, 2], stake: 10 }, { betType: 'corner', numbers: [0, 1, 2, 3], stake: 10 }]);
    expect(good.round.status).toBe('spinning');
  }, 60_000);
});
