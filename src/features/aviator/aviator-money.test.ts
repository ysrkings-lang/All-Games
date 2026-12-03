// Aviator MONEY logic, tested against the REAL SQL of the migrations in a throw-away PostgreSQL 17 (never the live database).
// All Aviator rules live in the database (0025 tables + functions, 0032 one-wallet versions, 0041 engine tick), so that is what runs here.
// Uses the dev packages embedded-postgres + pg. If the temporary PostgreSQL cannot start, these tests FAIL (they never skip).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import EmbeddedPostgres from 'embedded-postgres';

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

const K = 0.00007; // the engine's growth constant (0025): multiplier = floor(100 * e^(K * elapsed_ms)) / 100

describe('Aviator money logic (real SQL in a temporary PostgreSQL)', () => {
  let pg: any; let c: any; let dbDir = ''; let uidSeq = 0;

  const q = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows as any[];
  const as = (uid: string | null) => q(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
  async function newUser(coins: number) {
    const id = `00000000-0000-4000-8000-${String(++uidSeq).padStart(12, '0')}`;
    await q(`insert into auth.users(id) values ($1)`, [id]);
    await q(`insert into public.profiles(id, display_name) values ($1, $2)`, [id, `Tester${uidSeq}`]);
    await q(`insert into public.wallets(user_id, coins) values ($1, $2)`, [id, coins]);
    await q(`insert into public.av_profiles(id, display_name, client_seed, currency, age_confirmed_at) values ($1, $2, $3, 'INR', now())`, [id, `Tester${uidSeq}`, `seed-of-${uidSeq}-abcdef`]);
    return id;
  }
  const coins = async (uid: string) => Number((await q(`select coins from public.wallets where user_id = $1`, [uid]))[0].coins);
  const newRound = async () => Number((await q(`select av_engine_create_round() as id`))[0].id);
  const bet = async (uid: string, panel: number, amount: number, auto: number | null = null) => {
    await as(uid); return (await q(`select av_place_bet($1, $2, $3) as r`, [panel, amount, auto]))[0].r as { bet_id: string; round_id: number; balance: number };
  };
  /** Gives the round a known secret seed whose crash point is at least 1.5x (the real draw can legitimately be 1.00x = crash at take-off, which would make a scenario random).
   *  The published hash is updated to match, so the fairness proof still holds. The crash point itself is still computed by the real formula at take-off. */
  async function pickSeed(round: number, accept: (cp: number) => boolean = (cp) => cp >= 1.5, tries = 3000) {
    for (let i = 0; i < tries; i++) {
      const seed = `fixture-seed-${round}-${i}`;
      const rows = await q(`select av_compute_crash_point($2, coalesce((select string_agg(x.client_seed, '-') from (select p.client_seed from av_bets bb join av_profiles p on p.id = bb.user_id where bb.round_id = $1 and bb.status = 'active' and not bb.is_bot order by bb.created_at, bb.id limit 3) x), (select server_seed_hash from av_rounds where id < $1 order by id desc limit 1), 'genesis'), $1::bigint) as cp`, [round, seed]);
      if (accept(Number(rows[0].cp))) {
        await q(`update av_seeds set server_seed = $2 where round_id = $1`, [round, seed]);
        await q(`update av_rounds set server_seed_hash = encode(extensions.digest($2, 'sha256'), 'hex') where id = $1`, [round, seed]);
        return;
      }
    }
    throw new Error('no fixture seed found');
  }
  /** Betting -> running (the round has just started), then the crash point and the crash moment are set to what the scenario needs, `elapsedMs` after take-off. */
  async function fly(round: number, crash: number, elapsedMs: number) {
    await pickSeed(round);
    await q(`update av_rounds set starts_at = clock_timestamp() - interval '200 milliseconds' where id = $1`, [round]);
    await q(`select av_engine_tick(true)`);
    expect((await q(`select status from av_rounds where id = $1`, [round]))[0].status).toBe('running');
    await q(`update av_rounds set starts_at = clock_timestamp() - ($2::text || ' milliseconds')::interval where id = $1`, [round, elapsedMs]);
    await q(`update av_seeds set crash_point = $2::numeric, crash_at = (select starts_at from av_rounds where id = $1) + (ln($3::double precision) / ${K}) * interval '1 millisecond' where round_id = $1`, [round, crash, crash]);
  }
  const crashMs = (crash: number) => Math.log(crash) / K;
  const bets = (round: number) => q(`select * from av_bets where round_id = $1 order by created_at, id`, [round]);

  beforeAll(async () => {
    dbDir = join(tmpdir(), `jsk-av-money-${Date.now()}`);
    pg = new EmbeddedPostgres({ databaseDir: dbDir, user: 'postgres', password: 'x', port: 54831, persistent: false, onLog: () => {}, onError: () => {} });
    await pg.initialise(); await pg.start();
    c = pg.getPgClient(); await c.connect();
    // minimal stand-ins for the Supabase parts the Aviator SQL relies on
    await q(`
      create role anon nologin; create role authenticated nologin; create role service_role nologin;
      create schema extensions; create extension pgcrypto with schema extensions; create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create function auth.role() returns text language sql stable as $$ select 'service_role' $$;
      create table public.profiles (id uuid primary key references auth.users(id), display_name text);
      create table public.wallets (user_id uuid primary key references auth.users(id), coins integer not null default 0 check (coins >= 0));
      create table public.coin_ledger (id uuid primary key default gen_random_uuid(), user_id uuid not null, amount integer not null, reason text, reference text unique not null, created_at timestamptz not null default now());
      create table public.player_heartbeats (user_id uuid not null, game text not null, ref text, last_heartbeat timestamptz not null default now(), primary key (user_id, game));
      create table public.disconnect_events (id bigint generated always as identity primary key, user_id uuid not null, game text not null, ref text, kind text not null, detail jsonb not null default '{}', created_at timestamptz not null default now());
    `);
    await q(read('0025_aviator.sql'));                                   // tables, crash point, engine, player actions (first version)
    for (const f of ['game_coin_move']) await q(fn('0032_one_wallet.sql', f));
    for (const f of ['av_engine_pay_bet', 'av_cancel_bet', 'av_cash_out', 'av_get_state', 'av_place_bet']) await q(fn('0032_one_wallet.sql', f)); // one-wallet versions
    await q(`alter table public.av_cashouts drop constraint if exists av_cashouts_kind_check; alter table public.av_cashouts add constraint av_cashouts_kind_check check (kind in ('manual','auto','offline'))`);
    await q(fn('0041_disconnect_protection.sql', 'av_engine_tick'));      // the engine tick that is live now
    // MUTATION CHECK switch (temporary experiments only): AV_MUTATE=<name> installs a deliberately broken COPY of one function in this throw-away database.
    const mutate = process.env['AV_MUTATE'];
    const swap = async (file: string, name: string, from: string | RegExp, to: string) => { const src = fn(file, name); const out = src.replace(from, to); if (out === src) throw new Error(`mutation did not apply to ${name}`); await q(out); };
    if (mutate === 'pay-plus-one') await swap('0032_one_wallet.sql', 'av_engine_pay_bet', "v_pay := trunc(b.amount * p_mult, CASE WHEN b.user_id IS NULL THEN 2 ELSE 0 END);", "v_pay := trunc(b.amount * p_mult, CASE WHEN b.user_id IS NULL THEN 2 ELSE 0 END) + 1;");
    if (mutate === 'double-cashout') {
      await q(`alter table av_cashouts drop constraint av_cashouts_bet_id_key`);
      await swap('0032_one_wallet.sql', 'av_engine_pay_bet', "AND status = 'active' FOR UPDATE", "FOR UPDATE");
      await q((fn('0032_one_wallet.sql', 'av_engine_pay_bet')).replace("AND status = 'active' FOR UPDATE", "FOR UPDATE").replace("'av-win:' || b.id::text", "'av-win:' || b.id::text || clock_timestamp()::text"));
    }
    // EXACT-TIE support: the real function reads the server clock, which always moves on, so a tie with the crash instant cannot be produced with the real clock.
    // Test copy = the SAME function text (checked in test 2c); only its search_path lists public before pg_catalog so that a controllable clock_timestamp() in public is used by it
    // (and by nothing else). Without test.frozen_now set, that clock is the real one.
    await q(`create or replace function public.clock_timestamp() returns timestamptz language sql volatile as $$ select coalesce(nullif(current_setting('test.frozen_now', true), '')::timestamptz, pg_catalog.clock_timestamp()) $$`);
    let cashOut = fn('0032_one_wallet.sql', 'av_cash_out');
    if (mutate === 'cashout-gt') { const m = cashOut.replace("IF v_now >= s.crash_at THEN RAISE EXCEPTION 'Too late", "IF v_now > s.crash_at THEN RAISE EXCEPTION 'Too late"); if (m === cashOut) throw new Error('mutation did not apply'); cashOut = m; }
    const shadowed = cashOut.replace('SET search_path = public AS', 'SET search_path = public, pg_catalog AS'); if (shadowed === cashOut) throw new Error('search_path not found in av_cash_out');
    await q(shadowed);
    await q(`update av_config set value = 'false'::jsonb where key = 'demo_bots_enabled'`); // no computer bettors unless a test adds one
  }, 180_000);

  afterAll(async () => {
    try { await c?.end(); } catch { /* ignore */ }
    try { await pg?.stop(); } catch { /* ignore */ }
    try { rmSync(dbDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }, 60_000);

  // ---------------------------------------------------------------- 1. payout
  it('1. payout = bet x multiplier: 2.00x on 100 pays exactly 200, 1.01x pays 101, 10.00x pays 1000', async () => {
    const a = await newUser(1000), b = await newUser(1000);
    const r = await newRound();
    const b1 = await bet(a, 1, 100), b2 = await bet(a, 2, 100), b3 = await bet(b, 1, 100);
    expect(await coins(a)).toBe(800);
    await fly(r, 50, 1000);
    expect(Number((await q(`select av_engine_pay_bet($1, 2.00, 'manual') as p`, [b1.bet_id]))[0].p)).toBe(200);
    expect(Number((await q(`select av_engine_pay_bet($1, 1.01, 'manual') as p`, [b2.bet_id]))[0].p)).toBe(101);
    expect(Number((await q(`select av_engine_pay_bet($1, 10.00, 'manual') as p`, [b3.bet_id]))[0].p)).toBe(1000);
    expect(await coins(a)).toBe(800 + 200 + 101);
    expect(await coins(b)).toBe(900 + 1000);
    const rows = await bets(r);
    expect(rows.map((x) => [x.status, Number(x.cashout_multiplier), Number(x.payout)])).toEqual([['cashed_out', 2, 200], ['cashed_out', 1.01, 101], ['cashed_out', 10, 1000]]);
  }, 60_000);

  it('1b. no cash-out before the crash = the bet is lost, payout 0, nothing is paid back', async () => {
    const a = await newUser(500);
    const r = await newRound(); await bet(a, 1, 100);
    await fly(r, 1.5, crashMs(1.5) + 5000);                  // the plane is already gone
    await q(`select av_engine_tick(true)`);
    const [row] = await bets(r);
    expect(row.status).toBe('lost'); expect(row.payout === null || Number(row.payout) === 0).toBe(true);
    expect(await coins(a)).toBe(400);
    expect(Number((await q(`select count(*) n from coin_ledger where reference like 'av-win:%' and user_id = $1`, [a]))[0].n)).toBe(0);
    expect((await q(`select status, crash_point from av_rounds where id = $1`, [r]))[0]).toEqual({ status: 'crashed', crash_point: '1.50' });
  }, 60_000);

  // ---------------------------------------------------------------- 2. cash-out after the crash
  it('2. a cash-out after the crash point is refused (the server clock decides) and just before it still pays at most the crash point', async () => {
    const a = await newUser(1000), b = await newUser(1000);
    const r = await newRound(); const ba = await bet(a, 1, 100), bb = await bet(b, 1, 100);
    await fly(r, 3.0, crashMs(3.0) + 1);                      // 1 ms after the crash moment
    await as(a);
    await expect(q(`select av_cash_out($1)`, [ba.bet_id])).rejects.toThrow(/Too late/);
    expect(await coins(a)).toBe(900);                         // still just the lost bet
    // other round: 300 ms before the crash moment => accepted, never above the crash point
    const a2 = await newUser(1000);
    const r2 = await newRound(); const bx = await bet(a2, 1, 100);
    await fly(r2, 3.0, crashMs(3.0) - 300);
    await as(a2);
    const res = (await q(`select av_cash_out($1) as r`, [bx.bet_id]))[0].r as { multiplier: number; payout: number };
    expect(res.multiplier).toBeGreaterThan(1); expect(res.multiplier).toBeLessThanOrEqual(3.0);
    expect(Number(res.payout)).toBe(Math.floor(100 * Number(res.multiplier)));
    expect(bb.bet_id).toBeTruthy();
  }, 60_000);

  it('2b. the client cannot supply a time or a multiplier, and the code refuses at the exact crash instant (>=)', async () => {
    const args = (await q(`select pg_get_function_arguments('av_cash_out(uuid)'::regprocedure) a`))[0].a;
    expect(args).toBe('p_bet uuid');                                                   // the only input is which bet
    const src = (await q(`select prosrc from pg_proc where proname = 'av_cash_out'`))[0].prosrc as string;
    expect(src).toMatch(/v_now := clock_timestamp\(\)/);                               // the SERVER clock
    expect(src).toMatch(/IF v_now >= s\.crash_at THEN RAISE EXCEPTION 'Too late/);     // equal instant = too late
    expect(src).toMatch(/least\(v_m, s\.crash_point\)/);                               // never above the crash point
  });


  // ---------------------------------------------------------------- 2c. exact tie with the crash instant
  it('2c. the test copy of av_cash_out is the real function text (only its search_path differs)', async () => {
    if (process.env['AV_MUTATE']) return;                                     // under a mutation experiment the copy is deliberately different
    const real = fn('0032_one_wallet.sql', 'av_cash_out');
    const body = (t: string) => { const tag = /\$[A-Za-z_]*\$/.exec(t)![0]; const i = t.indexOf(tag) + tag.length; return t.slice(i, t.indexOf(tag, i)); };
    expect((await q(`select prosrc from pg_proc where proname = 'av_cash_out'`))[0].prosrc).toBe(body(real));
  });

  it('2d. EXACT TIE: when the server clock equals the crash instant to the microsecond, the cash-out is refused; 1 microsecond earlier it is accepted', async () => {
    const a = await newUser(1000);
    const r = await newRound(); const b = await bet(a, 1, 100);
    await fly(r, 3.0, 5000);                                                  // in flight; the real clock is still ~10 s before the crash
    const crashAt = (await q(`select crash_at::text t from av_seeds where round_id = $1`, [r]))[0].t as string;
    await as(a);
    // the clock stands exactly on the crash instant
    await q('begin'); await q(`select set_config('test.frozen_now', $1, true)`, [crashAt]);
    await expect(q(`select av_cash_out($1)`, [b.bet_id])).rejects.toThrow(/Too late/);
    await q('rollback');
    expect(await coins(a)).toBe(900); expect((await bets(r))[0].status).toBe('active');
    // one microsecond earlier: accepted, at most the crash point
    await q('begin'); await q(`select set_config('test.frozen_now', ($1::timestamptz - interval '1 microsecond')::text, true)`, [crashAt]);
    const res = (await q(`select av_cash_out($1) as r`, [b.bet_id]))[0].r as { multiplier: number; payout: number };
    await q('rollback');
    expect(res.multiplier).toBeLessThanOrEqual(3.0); expect(res.multiplier).toBeGreaterThan(2.9); expect(Number(res.payout)).toBe(Math.floor(100 * Number(res.multiplier)));
  }, 60_000);

  it('2e. (literal method) crash time = transaction start: refused; note this is NOT an exact tie because the clock has moved on by the time of the call', async () => {
    const a = await newUser(1000);
    const r = await newRound(); const b = await bet(a, 1, 100);
    await fly(r, 3.0, 5000); await as(a);
    await q('begin'); await q(`update av_seeds set crash_at = now() where round_id = $1`, [r]);
    await expect(q(`select av_cash_out($1)`, [b.bet_id])).rejects.toThrow(/Too late/);
    await q('rollback');
  }, 60_000);

  // ---------------------------------------------------------------- 3. the crash point is server-side and secret
  it('3. the crash point and seed are hidden until the crash; afterwards they match the published hash and the formula', async () => {
    const a = await newUser(1000);
    const r = await newRound(); await bet(a, 1, 100);
    await pickSeed(r);
    await q(`update av_rounds set starts_at = clock_timestamp() - interval '200 milliseconds' where id = $1`, [r]);
    await q(`select av_engine_tick(true)`);                   // take-off: the crash point is drawn from the hidden seed
    await as(a);
    const state = (await q(`select av_get_state() as s`))[0].s;
    expect(state.round.status).toBe('running');
    expect(state.round.crash_point).toBeNull();               // not sent while the plane is flying
    const seed = (await q(`select server_seed, crash_point from av_seeds where round_id = $1`, [r]))[0];
    expect(seed.crash_point).not.toBeNull();                  // it exists on the server...
    expect(JSON.stringify(state)).not.toContain(seed.server_seed);   // ...but neither the seed nor the point is in what the client gets
    expect((await q(`select server_seed from av_rounds where id = $1`, [r]))[0].server_seed).toBeNull();
    for (const role of ['anon', 'authenticated']) {
      expect((await q(`select has_table_privilege($1, 'public.av_seeds', 'SELECT') p`, [role]))[0].p).toBe(false);
      for (const t of ['av_rounds', 'av_seeds', 'av_bets', 'av_cashouts']) {
        for (const verb of ['INSERT', 'UPDATE', 'DELETE']) expect((await q(`select has_table_privilege($1, $2, $3) p`, [role, `public.${t}`, verb]))[0].p).toBe(false);
      }
    }
    // crash it naturally and check the published proof
    await q(`update av_seeds set crash_at = clock_timestamp() - interval '1 second' where round_id = $1`, [r]);
    await q(`select av_engine_tick(true)`);
    const done = (await q(`select r.*, encode(extensions.digest(r.server_seed, 'sha256'), 'hex') as h, av_compute_crash_point(r.server_seed, r.client_seed, r.id) as again from av_rounds r where id = $1`, [r]))[0];
    expect(done.status).toBe('crashed');
    expect(done.h).toBe(done.server_seed_hash);               // the hash shown BEFORE the round matches the seed shown after it
    expect(Number(done.crash_point)).toBe(Number(done.again)); // and the crash point is exactly the formula's result
    // the place-bet / cash-out signatures have no way to pass a crash point or seed
    expect((await q(`select pg_get_function_arguments('av_place_bet(integer, numeric, numeric)'::regprocedure) a`))[0].a).toBe('p_panel integer, p_amount numeric, p_auto_cashout numeric DEFAULT NULL::numeric');
  }, 60_000);

  // ---------------------------------------------------------------- 4. coin conservation
  it('4. over a round: sum of wallet changes = -(sum of bets) + (sum of payouts); no double cash-out, no double settlement, never below 0', async () => {
    const A = await newUser(1000), B = await newUser(1000), C = await newUser(1000);
    const before = (await coins(A)) + (await coins(B)) + (await coins(C));
    const r = await newRound();
    const ba = await bet(A, 1, 100), bb = await bet(B, 1, 50, 1.5), bc = await bet(C, 1, 25);
    await fly(r, 3.0, crashMs(1.6));                          // flying, past B's 1.50x auto cash-out, before the crash
    await q(`select av_engine_tick(true)`);                   // B is paid automatically
    expect(Number((await q(`select av_engine_pay_bet($1, 2.00, 'manual') as p`, [ba.bet_id]))[0].p)).toBe(200);   // A cashes out at 2.00x
    // a second cash-out of the same bet changes nothing
    expect((await q(`select av_engine_pay_bet($1, 2.00, 'manual') as p`, [ba.bet_id]))[0].p).toBeNull();
    await as(A);
    const again = (await q(`select av_cash_out($1) as r`, [ba.bet_id]))[0].r;
    expect(Number(again.payout)).toBe(200);
    // the round ends: C never cashed out
    await q(`update av_seeds set crash_at = clock_timestamp() - interval '1 second' where round_id = $1`, [r]);
    for (let i = 0; i < 3; i++) await q(`select av_engine_tick(true)`);   // repeated settlement calls
    const rows = await bets(r);
    const payouts = rows.reduce((s, x) => s + (x.status === 'cashed_out' ? Number(x.payout) : 0), 0);
    const staked = rows.reduce((s, x) => s + Number(x.amount), 0);
    expect(rows.map((x) => x.status)).toEqual(['cashed_out', 'cashed_out', 'lost']);
    expect(payouts).toBe(200 + 75);                           // B: trunc(50 x 1.50) = 75
    const after = (await coins(A)) + (await coins(B)) + (await coins(C));
    expect(after - before).toBe(-staked + payouts);           // the conservation law
    expect(after - before).toBe(100);
    expect(Number((await q(`select count(*) n from coin_ledger where reference like 'av-win:%' and user_id in ($1,$2,$3)`, [A, B, C]))[0].n)).toBe(2);  // each win written once
    expect(Number((await q(`select coalesce(sum(amount),0) s from coin_ledger where user_id in ($1,$2,$3) and reference like 'av-%'`, [A, B, C]))[0].s)).toBe(after - before);
    expect(bb.bet_id && bc.bet_id).toBeTruthy();
  }, 60_000);

  it('4b. a bet that the balance cannot pay is refused, the wallet stays as it was and no bet row is left', async () => {
    const d = await newUser(30);
    const r = await newRound();
    await as(d);
    await expect(q(`select av_place_bet(1, 100, null)`)).rejects.toThrow(/Not enough coins/);
    expect(await coins(d)).toBe(30);
    expect((await bets(r)).length).toBe(0);
    const mv = (await q(`select game_coin_move($1, -31, 'test-overdraw', 'aviator') as m`, [d]))[0].m;
    expect(mv.ok).toBe(false); expect(await coins(d)).toBe(30);   // the wallet can never go below 0
    const dup1 = (await q(`select game_coin_move($1, -10, 'test-same-ref', 'aviator') as m`, [d]))[0].m;
    const dup2 = (await q(`select game_coin_move($1, -10, 'test-same-ref', 'aviator') as m`, [d]))[0].m;
    expect(dup1.ok && !dup1.duplicate).toBe(true); expect(dup2.duplicate).toBe(true); expect(await coins(d)).toBe(20);  // the same reference never moves coins twice
  }, 60_000);

  // ---------------------------------------------------------------- 5. betting window
  it('5. a bet is refused once the round has started, and a second bet on the same panel is refused', async () => {
    const a = await newUser(1000);
    const r = await newRound();
    await bet(a, 1, 100);
    await as(a);
    await expect(q(`select av_place_bet(1, 50, null)`)).rejects.toThrow(/already have a bet on this panel/);
    await q(`update av_rounds set starts_at = clock_timestamp() - interval '100 milliseconds' where id = $1`, [r]);   // take-off moment has passed
    await expect(q(`select av_place_bet(2, 50, null)`)).rejects.toThrow(/Betting is closed/);
    expect(await coins(a)).toBe(900);
    // limits on the amount
    const r2 = await newRound(); await as(a);
    await expect(q(`select av_place_bet(1, 0, null)`)).rejects.toThrow(/Minimum bet/);
    await expect(q(`select av_place_bet(1, 10001, null)`)).rejects.toThrow(/Maximum bet/);
    expect(r2).toBeGreaterThan(r);
  }, 60_000);

  // ---------------------------------------------------------------- 6. rounding
  it('6. rounding rule: bets are whole coins; the multiplier has 2 decimals (rounded down); a person is paid whole coins (rounded down), a computer bettor 2 decimals', async () => {
    const a = await newUser(1000);
    const r = await newRound(); const b = await bet(a, 1, 33);
    await as(a);
    await expect(q(`select av_place_bet(2, 10.5, null)`)).rejects.toThrow(/whole coins/);
    await fly(r, 50, 1000);
    expect(Number((await q(`select av_engine_pay_bet($1, 1.37, 'manual') as p`, [b.bet_id]))[0].p)).toBe(45);   // 33 x 1.37 = 45.21 -> 45
    expect(await coins(a)).toBe(1000 - 33 + 45);
    // a computer bettor has no wallet and keeps 2 decimals
    const bot = (await q(`insert into av_bets (round_id, player_label, is_bot, amount, panel) values ($1, 'AI Bot 1', true, 33, 1) returning id`, [r]))[0].id;
    expect(Number((await q(`select av_engine_pay_bet($1, 1.37, 'auto') as p`, [bot]))[0].p)).toBe(45.21);
    // the live multiplier is floor(100 x e^(K x t)) / 100: at most 2 decimals, and cash-out pays floor(bet x that)
    const r2 = await newRound(); const a2 = await newUser(1000); const b2 = await bet(a2, 1, 77);
    await fly(r2, 50, 5000); await as(a2);
    const out = (await q(`select av_cash_out($1) as r`, [b2.bet_id]))[0].r as { multiplier: number; payout: number };
    expect(Math.round(Number(out.multiplier) * 100)).toBeCloseTo(Number(out.multiplier) * 100, 6);
    expect(Number(out.payout)).toBe(Math.floor(77 * Number(out.multiplier)));
  }, 60_000);


  // ---------------------------------------------------------------- a) the seed hash is published before betting and never changes
  it('a. the hash of the seed is published when the round opens (before any bet) and stays the same through bets, take-off and the crash', async () => {
    const a = await newUser(1000), b = await newUser(1000);
    const r = await newRound();
    await as(a);
    const open = (await q(`select av_get_state() as s`))[0].s;
    expect(open.round.id).toBe(r); expect(open.round.status).toBe('betting');
    const hash = open.round.server_seed_hash as string;
    expect(hash).toMatch(/^[0-9a-f]{64}$/);                                   // published while betting is still open, with no bet placed yet
    expect((await bets(r)).length).toBe(0);
    expect((await q(`select server_seed from av_rounds where id = $1`, [r]))[0].server_seed).toBeNull();   // the seed itself stays secret
    expect((await q(`select encode(extensions.digest(server_seed, 'sha256'), 'hex') h from av_seeds where round_id = $1`, [r]))[0].h).toBe(hash);   // and the hash really is the hash of the hidden seed
    await bet(a, 1, 100); await bet(b, 1, 50);
    const hashOf = async () => ({ round: (await q(`select server_seed_hash from av_rounds where id = $1`, [r]))[0].server_seed_hash, state: (await q(`select av_get_state() as s`))[0].s.round.server_seed_hash });
    expect(await hashOf()).toEqual({ round: hash, state: hash });             // unchanged after bets
    await pickSeed(r);                                                         // (fixture seed + its hash; see pickSeed) - then the hash must again stay put
    const hash2 = (await q(`select server_seed_hash from av_rounds where id = $1`, [r]))[0].server_seed_hash as string;
    await q(`update av_rounds set starts_at = clock_timestamp() - interval '200 milliseconds' where id = $1`, [r]);
    await q(`select av_engine_tick(true)`);
    expect((await hashOf()).round).toBe(hash2);                                // unchanged at take-off
    await q(`update av_seeds set crash_at = clock_timestamp() - interval '1 second' where round_id = $1`, [r]);
    await q(`select av_engine_tick(true)`);
    const done = (await q(`select server_seed, server_seed_hash, encode(extensions.digest(server_seed, 'sha256'), 'hex') h from av_rounds where id = $1`, [r]))[0];
    expect(done.server_seed_hash).toBe(hash2); expect(done.h).toBe(hash2);     // unchanged after the crash, and the revealed seed matches it
  }, 60_000);

  // ---------------------------------------------------------------- b) instant crash at 1.00x
  it('b. instant crash (1.00x): every bet in the round loses, a cash-out is refused, and coins are conserved', async () => {
    const A = await newUser(1000), B = await newUser(1000), C = await newUser(1000);
    const before = (await coins(A)) + (await coins(B)) + (await coins(C));
    const r = await newRound();
    const ba = await bet(A, 1, 100), bb = await bet(B, 1, 50, 1.01), bc = await bet(C, 1, 25);   // B even has an auto cash-out at 1.01x
    await pickSeed(r, (cp) => cp === 1, 20000);                                // a seed whose REAL formula result is exactly 1.00x
    await q(`update av_rounds set starts_at = clock_timestamp() - interval '200 milliseconds' where id = $1`, [r]);
    await q(`select av_engine_tick(true)`);                                    // take-off and crash happen at the same moment
    const round = (await q(`select status, crash_point from av_rounds where id = $1`, [r]))[0];
    expect(round).toEqual({ status: 'crashed', crash_point: '1.00' });
    const rows = await bets(r);
    expect(rows.map((x) => x.status)).toEqual(['lost', 'lost', 'lost']);      // all bets lose, even the one with auto cash-out 1.01x
    expect(rows.every((x) => x.payout === null || Number(x.payout) === 0)).toBe(true);
    for (const [uid, id] of [[A, ba.bet_id], [B, bb.bet_id], [C, bc.bet_id]] as const) { await as(uid); await expect(q(`select av_cash_out($1)`, [id])).rejects.toThrow(/Too late/); }
    expect(Number((await q(`select count(*) n from av_cashouts where round_id = $1`, [r]))[0].n)).toBe(0);
    expect(Number((await q(`select count(*) n from coin_ledger where reference like 'av-win:%' and user_id in ($1,$2,$3)`, [A, B, C]))[0].n)).toBe(0);
    const after = (await coins(A)) + (await coins(B)) + (await coins(C));
    expect(after - before).toBe(-(100 + 50 + 25));                            // conservation: -(stakes) + 0 payouts
    expect([await coins(A), await coins(B), await coins(C)]).toEqual([900, 950, 975]);
  }, 120_000);

  // ---------------------------------------------------------------- extra: disconnect cash-out (0041)
  it('7. a player offline for 10 s is cashed out once at the current multiplier (never after the crash)', async () => {
    const a = await newUser(1000);
    const r = await newRound(); const b = await bet(a, 1, 100);
    await q(`insert into player_heartbeats (user_id, game, last_heartbeat) values ($1, 'aviator', now() - interval '30 seconds')`, [a]);
    await fly(r, 50, 5000);
    await q(`select av_engine_tick(true)`); await q(`select av_engine_tick(true)`);
    const [row] = await bets(r);
    expect(row.status).toBe('cashed_out');
    expect(Number((await q(`select count(*) n from av_cashouts where bet_id = $1 and kind = 'offline'`, [b.bet_id]))[0].n)).toBe(1);
    expect(Number((await q(`select count(*) n from coin_ledger where reference = 'av-win:' || $1::text`, [b.bet_id]))[0].n)).toBe(1);
    expect(await coins(a)).toBe(900 + Number(row.payout));
  }, 60_000);
});
