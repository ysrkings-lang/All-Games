// Teen Patti POT money logic, tested against the REAL SQL (tp_debit_chips and tp_pay_pot from 0032, on top of game_coin_move) in a throw-away PostgreSQL 17.
// settleRound (TypeScript) only decides WHO is paid and passes round.pot; the amount and the once-only rule are the database's. If the temporary PostgreSQL cannot start, these tests FAIL.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startPg } from '@/test/embedded-pg';

const MIG = join(process.cwd(), 'drizzle', 'migrations');
const read = (f: string) => readFileSync(join(MIG, f), 'utf8');
function fn(file: string, name: string): string {
  const src = read(file);
  const start = src.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (start < 0) throw new Error(`${name} not found in ${file}`);
  const tag = /\$[A-Za-z_]*\$/.exec(src.slice(start))![0];
  const open = src.indexOf(tag, start); const close = src.indexOf(tag, open + tag.length);
  return src.slice(start, close + tag.length) + ';';
}

describe('Teen Patti pot money (real SQL in a temporary PostgreSQL)', () => {
  let pg: any; let c: any; let dbDir = ''; let n = 0;
  const q = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows as any[];
  const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  async function user(coins: number) { const u = id(); await q(`insert into auth.users(id) values ($1)`, [u]); await q(`insert into public.wallets(user_id, coins) values ($1, $2)`, [u, coins]); await q(`insert into public.tp_players(id) values ($1)`, [u]); return u; }
  const bal = async (u: string) => Number((await q(`select coins from public.wallets where user_id = $1`, [u]))[0].coins);
  const debit = async (u: string, amount: number, round: string, ref: string) => (await q(`select public.tp_debit_chips($1, $2, 'bet', $3, $4) as r`, [u, amount, round, ref]))[0].r;
  const pay = async (u: string, round: string, amount: number) => (await q(`select public.tp_pay_pot($1, $2, $3, 'won') as r`, [u, round, amount]))[0].r;

  beforeAll(async () => {
    dbDir = join(tmpdir(), `jsk-tp-money-${Date.now()}`);
    ({ pg, c } = await startPg(dbDir, 54834));
    await q(`
      create role anon nologin; create role authenticated nologin; create role service_role nologin;
      create schema auth; create table auth.users (id uuid primary key);
      create function auth.role() returns text language sql stable as $$ select 'service_role' $$;
      create table public.wallets (user_id uuid primary key references auth.users(id), coins integer not null default 0 check (coins >= 0));
      create table public.coin_ledger (id uuid primary key default gen_random_uuid(), user_id uuid not null, amount integer not null, reason text, reference text unique not null, created_at timestamptz not null default now());
      create table public.tp_players (id uuid primary key, total_winnings bigint not null default 0, updated_at timestamptz);
      create table public.tp_wallet_transactions (id uuid primary key default gen_random_uuid(), user_id uuid, type text, amount bigint, balance_after bigint, description text, reference_id text, reference text unique);
    `);
    await q(fn('0032_one_wallet.sql', 'game_coin_move'));
    await q(fn('0032_one_wallet.sql', 'tp_debit_chips'));
    // MUTATION CHECK switch (temporary experiments only): TP_MUTATE=<name> installs a deliberately broken COPY of tp_pay_pot in this throw-away database.
    const mutate = process.env['TP_MUTATE']; const real = fn('0032_one_wallet.sql', 'tp_pay_pot');
    const swap = async (pairs: [string, string][]) => { let out = real; for (const [a, b] of pairs) { const next = out.replace(a, b); if (next === out) throw new Error('mutation did not apply: ' + a); out = next; } await q(out); };
    if (mutate === 'pot-plus-one') await swap([["mv := public.game_coin_move(p_user, p_amount, 'tp:' || ref, 'teenpatti');", "mv := public.game_coin_move(p_user, p_amount + 1, 'tp:' || ref, 'teenpatti');"]]);
    if (mutate === 'settle-twice') await swap([["'tp:' || ref, 'teenpatti'", "'tp:' || ref || clock_timestamp()::text, 'teenpatti'"]]);
    if (!mutate) await q(real);
  }, 180_000);

  afterAll(async () => {
    try { await c?.end(); } catch { /* ignore */ }
    try { await pg?.stop(); } catch { /* ignore */ }
    try { rmSync(dbDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }, 60_000);

  it('1. a round of 3 people: every bet is taken once, the winner is paid exactly the pot, and the coins add up (nothing created, nothing lost)', async () => {
    const [a, b, d] = [await user(1000), await user(1000), await user(1000)]; const round = id();
    await debit(a, 100, round, `${round}:a:1`); await debit(b, 250, round, `${round}:b:1`); await debit(d, 50, round, `${round}:d:1`);
    const pot = 100 + 250 + 50;
    expect([await bal(a), await bal(b), await bal(d)]).toEqual([900, 750, 950]);
    const out = await pay(b, round, pot);
    expect(out).toMatchObject({ ok: true, paid: true });
    expect([await bal(a), await bal(b), await bal(d)]).toEqual([900, 750 + 400, 950]);
    expect((await bal(a)) + (await bal(b)) + (await bal(d))).toBe(3000);
    expect(Number((await q(`select total_winnings from public.tp_players where id = $1`, [b]))[0].total_winnings)).toBe(400);
  });

  it('2. paying the same round twice (or five times) pays once', async () => {
    const w = await user(100); const round = id();
    expect(await pay(w, round, 300)).toMatchObject({ ok: true, paid: true });
    for (let i = 0; i < 5; i++) expect(await pay(w, round, 300)).toMatchObject({ ok: true, paid: false });
    expect(await bal(w)).toBe(400);
    expect(Number((await q(`select count(*) n from public.coin_ledger where user_id = $1`, [w]))[0].n)).toBe(1);
    expect(Number((await q(`select count(*) n from public.tp_wallet_transactions where user_id = $1 and type = 'table_win'`, [w]))[0].n)).toBe(1);
  });

  it('3. the same bet reference is taken once; a bet above the balance is refused and changes nothing; a 0 pot pays nothing; a negative amount is refused', async () => {
    const u = await user(100); const round = id();
    await debit(u, 40, round, `${round}:x`); await debit(u, 40, round, `${round}:x`);
    expect(await bal(u)).toBe(60);
    expect((await debit(u, 500, round, `${round}:y`)).ok).toBe(false);
    expect(await bal(u)).toBe(60);
    expect(await pay(u, id(), 0)).toMatchObject({ ok: true, paid: false });
    await expect(pay(u, id(), -5)).rejects.toThrow(/negative/);
    expect(await bal(u)).toBe(60);
  });
});
