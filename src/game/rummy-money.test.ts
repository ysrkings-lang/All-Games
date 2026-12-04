// Rummy COIN settlement, tested against the REAL SQL (settle_rummy_coins from 0044, on top of 0038: computers are backed by the house reserve) in a throw-away PostgreSQL 17 (never the live database),
// and cross-checked against the TypeScript mirror (settleCoins) on 300 random matches. If the temporary PostgreSQL cannot start, these tests FAIL (they never skip).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startPg } from '@/test/embedded-pg';
import { settleCoins } from './coin-settlement';

const MIG = join(process.cwd(), 'drizzle', 'migrations');
const read = (f: string) => readFileSync(join(MIG, f), 'utf8');
/** The 0045 function text (the live one) (between its CREATE and the closing $function$ tag). */
function settleFn(): string {
  const src = read('0045_ai_opponents_and_reports.sql');
  const start = src.indexOf('CREATE OR REPLACE FUNCTION public.settle_rummy_coins(');
  const open = src.indexOf('$function$', start); const close = src.indexOf('$function$', open + 10);
  return src.slice(start, close + 10) + ';';
}

describe('Rummy coin settlement (real SQL in a temporary PostgreSQL)', () => {
  let pg: any; let c: any; let dbDir = ''; let n = 0;
  const q = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows as any[];
  const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  /** A room with people at the given seats and balances. Seats that are not listed belong to computers (they have no wallet, no row). */
  async function room(level: number, people: { seat: number; coins: number }[]) {
    const id = uid(); await q(`insert into public.rooms(id, match_coins) values ($1, $2)`, [id, level]);
    const users: string[] = [];
    for (const p of people) {
      const u = uid(); users.push(u);
      await q(`insert into auth.users(id) values ($1)`, [u]); await q(`insert into public.profiles(id, display_name) values ($1, $2)`, [u, `Player ${n}`]); await q(`insert into public.wallets(user_id, coins) values ($1, $2)`, [u, p.coins]);
      await q(`insert into public.room_players(room_id, user_id, seat) values ($1, $2, $3)`, [id, u, p.seat]);
    }
    return { id, users };
  }
  const settle = async (id: string, winners: number[], seats: number, dropped: number[] = [], names: string[] = []) => (await q(`select public.settle_rummy_coins($1, $2::int[], $3, $4::int[], $5::text[]) as r`, [id, winners, seats, dropped, names]))[0].r as Record<string, number>;
  const bal = async (u: string) => Number((await q(`select coins from public.wallets where user_id = $1`, [u]))[0].coins);
  const house = async () => Number((await q(`select coins from public.house_wallet where id = 1`))[0].coins);
  const ledgerRows = async (id: string) => Number((await q(`select count(*) n from public.coin_ledger where reference like '%' || $1 || '%'`, [id]))[0].n);

  beforeAll(async () => {
    dbDir = join(tmpdir(), `jsk-rummy-money-${Date.now()}`);
    ({ pg, c } = await startPg(dbDir, 54833));
    await q(`
      create role anon nologin; create role authenticated nologin; create role service_role nologin;
      create schema auth; create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create function auth.role() returns text language sql stable as $$ select 'service_role' $$;
      create function public.has_role(u uuid, r text) returns boolean language sql stable as $$ select false $$;
      create table public.rooms (id uuid primary key, match_coins integer not null);
      create table public.room_players (room_id uuid not null references public.rooms(id), user_id uuid not null, seat integer not null);
      create table public.profiles (id uuid primary key, display_name text);
      create table public.tournament_matches (room_id uuid);
      create table public.virtual_sessions (room_id uuid);
      create table public.wallets (user_id uuid primary key references auth.users(id), coins integer not null default 0 check (coins >= 0));
      create table public.coin_ledger (id uuid primary key default gen_random_uuid(), user_id uuid not null, amount integer not null, reason text, reference text unique not null, created_at timestamptz not null default now());
    `);
    await q(read('0038_house_fee.sql')); await q(read('0044_house_reserve_settlement.sql')); await q(read('0045_ai_opponents_and_reports.sql'));
    // MUTATION CHECK switch (temporary experiments only): RM_MUTATE=<name> installs a deliberately broken COPY of the function in this throw-away database.
    const mutate = process.env['RM_MUTATE']; const real = settleFn();
    const swap = async (pairs: [string | RegExp, string][]) => { let out = real; for (const [a, b] of pairs) { const next = out.replace(a, b); if (next === out) throw new Error('mutation did not apply: ' + String(a)); out = next; } await q(out); };
        if (mutate === 'winner-plus-one') await swap([['share := gain / winners_total;', 'share := gain / winners_total + 1;']]);
    if (mutate === 'no-reserve-check') await swap([['IF reserve + house_net < 0 THEN', 'IF false THEN']]);
    if (mutate === 'settle-twice') await swap([
      ["IF EXISTS (SELECT 1 FROM public.rummy_settlements WHERE room_id = rid AND who = 'house') THEN", 'IF false THEN'],
      ["'rummy-loss:' || rid::text || ':' || rec.user_id::text)", "'rummy-loss:' || rid::text || ':' || rec.user_id::text || clock_timestamp()::text)"],
      ["'rummy-win:' || rid::text || ':' || rec.user_id::text)", "'rummy-win:' || rid::text || ':' || rec.user_id::text || clock_timestamp()::text)"],
      ["VALUES (rid, rec.user_id::text, rec.user_id, 'LOSS'", "VALUES (rid, rec.user_id::text || clock_timestamp()::text, rec.user_id, 'LOSS'"],
      ["VALUES (rid, rec.user_id::text, rec.user_id, 'WIN'", "VALUES (rid, rec.user_id::text || clock_timestamp()::text, rec.user_id, 'WIN'"],
      ["VALUES (rid, 'house', NULL,", "VALUES (rid, 'house' || clock_timestamp()::text, NULL,"],
    ]);
  }, 180_000);

  afterAll(async () => {
    try { await c?.end(); } catch { /* ignore */ }
    try { await pg?.stop(); } catch { /* ignore */ }
    try { rmSync(dbDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }, 60_000);

  it('1. two people at level 25: the loser pays 25, the winner gets 20, the house 5', async () => {
    const r = await room(25, [{ seat: 0, coins: 100 }, { seat: 1, coins: 100 }]); const h0 = await house();
    await settle(r.id, [0], 2);
    expect([await bal(r.users[0]!), await bal(r.users[1]!), (await house()) - h0]).toEqual([120, 75, 5]);
  });

  it('2. three people at level 100, one winner: losers pay 200, winner +170, house 30; coins are conserved', async () => {
    const r = await room(100, [{ seat: 0, coins: 500 }, { seat: 1, coins: 500 }, { seat: 2, coins: 500 }]); const h0 = await house();
    await settle(r.id, [2], 3);
    expect([await bal(r.users[0]!), await bal(r.users[1]!), await bal(r.users[2]!), (await house()) - h0]).toEqual([400, 400, 670, 30]);
  });

  it('3. a computer winner: the person pays the level to the house reserve (nobody else is paid)', async () => {
    const r = await room(100, [{ seat: 0, coins: 500 }, { seat: 1, coins: 500 }]); const h0 = await house();
    const out = await settle(r.id, [2], 3);                       // seat 2 is a computer
    expect(out).toEqual({ [r.users[0]!]: -100, [r.users[1]!]: -100 }); expect([await bal(r.users[0]!), await bal(r.users[1]!), (await house()) - h0]).toEqual([400, 400, 200]);
  });

  it('4. settling the same room twice (or five times) changes nothing after the first time', async () => {
    const r = await room(100, [{ seat: 0, coins: 500 }, { seat: 1, coins: 500 }]); const h0 = await house();
    await settle(r.id, [0], 2);
    const after = [await bal(r.users[0]!), await bal(r.users[1]!), (await house()) - h0, await ledgerRows(r.id)];
    for (let i = 0; i < 5; i++) await settle(r.id, [0], 2);
    expect([await bal(r.users[0]!), await bal(r.users[1]!), (await house()) - h0, await ledgerRows(r.id)]).toEqual(after);
    expect(after).toEqual([580, 400, 20, 2]);
  });

  it('5. a loser with less than the level pays only what they have (never below 0); a drop pays a flat 20', async () => {
    const a = await room(25, [{ seat: 0, coins: 100 }, { seat: 1, coins: 7 }]); const h0 = await house();
    await settle(a.id, [0], 2);
    expect([await bal(a.users[0]!), await bal(a.users[1]!), (await house()) - h0]).toEqual([106, 0, 1]);
    const d = await room(50, [{ seat: 0, coins: 200 }, { seat: 1, coins: 200 }]); const h1 = await house();
    await settle(d.id, [0], 2, [1]);
    expect([await bal(d.users[0]!), await bal(d.users[1]!), (await house()) - h1]).toEqual([216, 180, 4]);
  });

  it('6. a tie: two winners share the gain, rounding dust goes to the house, nothing is lost', async () => {
    const r = await room(100, [{ seat: 0, coins: 500 }, { seat: 1, coins: 500 }, { seat: 2, coins: 500 }]); const h0 = await house();
    await settle(r.id, [0, 1], 3);
    expect([await bal(r.users[0]!), await bal(r.users[1]!), await bal(r.users[2]!), (await house()) - h0]).toEqual([535, 535, 400, 30]);
  });

  it('7. 300 random matches: the SQL deltas and the house take equal the TypeScript settleCoins, and the coins always add up to 0', async () => {
    await setHouse(10_000_000);
    let seed = 12345; const rnd = (k: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % k; };
    for (let i = 0; i < 300; i++) {
      const level = [5, 10, 25, 50, 100, 500][rnd(6)]!; const seatCount = 2 + rnd(5);
      const seats = Array.from({ length: seatCount }, () => ({ human: rnd(4) !== 0, balance: rnd(3) === 0 ? rnd(level) : level + rnd(400), dropped: rnd(5) === 0 }));
      const winners = Array.from({ length: seatCount }, (_, s) => s).filter(() => rnd(3) === 0); if (winners.length === 0) winners.push(rnd(seatCount)); if (winners.length >= seatCount) winners.pop();
      const people = seats.map((s, seat) => ({ ...s, seat })).filter((s) => s.human);
      const r = await room(level, people.map((p) => ({ seat: p.seat, coins: p.balance }))); const h0 = await house();
      await settle(r.id, winners, seatCount, seats.map((s, k) => (s.dropped ? k : -1)).filter((k) => k >= 0));
      const ts = settleCoins(level, seats, winners);
      for (let k = 0; k < people.length; k++) expect([i, people[k]!.seat, (await bal(r.users[k]!)) - people[k]!.balance]).toEqual([i, people[k]!.seat, ts.deltas[people[k]!.seat]]);
      const houseTake = (await house()) - h0;
      expect([i, houseTake]).toEqual([i, ts.fee]);
      expect([i, ts.deltas.reduce((a, b) => a + b, 0) + houseTake]).toEqual([i, 0]);
    }
  }, 120_000);

  // ---------------------------------------------------------------- computers backed by the house reserve (0044)
  const setHouse = (n: number) => q(`update public.house_wallet set coins = $1 where id = 1`, [n]);
  const rows = (id: string) => q(`select who, result, amount from public.rummy_settlements where room_id = $1 order by who`, [id]);

  it('8. a person beats 2 computers: the person is credited 170, the reserve is debited 170 and the transaction is recorded', async () => {
    await setHouse(1000);
    const r = await room(100, [{ seat: 0, coins: 500 }]);
    const out = await settle(r.id, [0], 3);
    expect(out).toEqual({ [r.users[0]!]: 170 }); expect([await bal(r.users[0]!), await house()]).toEqual([670, 830]);
    const rs = await rows(r.id);
    expect(rs.map((x) => [x.result, Number(x.amount)]).sort()).toEqual([['HOUSE', -170], ['WIN', 170]]);
  });

  it('9. a person loses to a computer: the person pays 100, the reserve is credited 100', async () => {
    await setHouse(1000);
    const r = await room(100, [{ seat: 0, coins: 500 }]);
    await settle(r.id, [1], 3);
    expect([await bal(r.users[0]!), await house()]).toEqual([400, 1100]);
    expect((await rows(r.id)).map((x) => [x.result, Number(x.amount)]).sort()).toEqual([['HOUSE', 100], ['LOSS', -100]]);
  });

  it('10. a draw (a tie between a person and a computer) uses the tie rule: the gain is split, the computer half returns to the reserve', async () => {
    await setHouse(1000);
    const r = await room(100, [{ seat: 0, coins: 500 }]);
    await settle(r.id, [0, 1], 3);                                  // seat 1 is a computer, seat 2 a computer that lost
    expect([await bal(r.users[0]!), await house()]).toEqual([535, 965]);
  });

  it('11. a duplicate settlement request changes nothing: same balances, same 2 records, the reserve moves once', async () => {
    await setHouse(1000);
    const r = await room(100, [{ seat: 0, coins: 500 }]);
    await settle(r.id, [0], 3);
    for (let i = 0; i < 5; i++) expect(await settle(r.id, [0], 3)).toEqual({ [r.users[0]!]: 170 });
    expect([await bal(r.users[0]!), await house()]).toEqual([670, 830]);
    expect((await rows(r.id)).length).toBe(2);
    expect(Number((await q(`select count(*) n from public.coin_ledger where reference like '%' || $1 || '%'`, [r.id]))[0].n)).toBe(1);
    // the same room settled by two connections at the same moment
    const r2 = await room(100, [{ seat: 0, coins: 500 }]); const cs = await Promise.all([0, 1].map(async () => { const x = pg.getPgClient(); await x.connect(); return x; }));
    await Promise.all(cs.map((x) => x.query(`select public.settle_rummy_coins($1, $2::int[], 3, '{}'::int[])`, [r2.id, [0]])));
    await Promise.all(cs.map((x) => x.end()));
    expect([await bal(r2.users[0]!), (await rows(r2.id)).length]).toEqual([670, 2]);
  });

  it('12. the reserve cannot cover the payout: nothing moves, the match is parked for the admin, and a top-up settles it', async () => {
    await setHouse(50);
    const r = await room(100, [{ seat: 0, coins: 500 }, { seat: 1, coins: 500 }]);   // person 0 beats person 1 and one computer
    const out = await settle(r.id, [0], 3);
    expect(out).toHaveProperty('_held'); const held = Number((out as any)._held);
    expect([await bal(r.users[0]!), await bal(r.users[1]!), await house(), (await rows(r.id)).length]).toEqual([500, 500, 50, 0]);
    expect(Number((await q(`select needed from public.rummy_held where room_id = $1`, [r.id]))[0].needed)).toBe(held);
    const top = (await q(`select public.house_reserve_topup($1, 'test top-up') as r`, [held + 200]))[0].r;
    expect(top.settledHeld).toBe(1);
    expect(Number((await q(`select count(*) n from public.rummy_held where room_id = $1`, [r.id]))[0].n)).toBe(0);
    expect((await bal(r.users[0]!)) - 500).toBeGreaterThan(0); expect(await house()).toBeGreaterThanOrEqual(0);
    expect(Number((await q(`select count(*) n from public.rummy_settlements where room_id = $1`, [r.id]))[0].n)).toBe(3);
  });

  it('13. a person with too few coins pays only what they have to a computer winner (never below 0)', async () => {
    await setHouse(1000);
    const r = await room(100, [{ seat: 0, coins: 7 }]);
    await settle(r.id, [1], 2);
    expect([await bal(r.users[0]!), await house()]).toEqual([0, 1007]);
  });

  it('14. 24 matches settled at the same moment on 8 connections: every person and the reserve end exactly right', async () => {
    await setHouse(100000);
    const matches = []; for (let i = 0; i < 24; i++) matches.push(await room(100, [{ seat: 0, coins: 500 }]));
    const cs = await Promise.all(Array.from({ length: 8 }, async () => { const x = pg.getPgClient(); await x.connect(); return x; }));
    await Promise.all(matches.map((m, i) => cs[i % 8]!.query(`select public.settle_rummy_coins($1, $2::int[], 3, '{}'::int[])`, [m.id, i % 2 === 0 ? [0] : [1]])));
    await Promise.all(cs.map((x) => x.end()));
    let people = 0;
    for (let i = 0; i < 24; i++) { const b = await bal(matches[i]!.users[0]!); expect(b).toBe(i % 2 === 0 ? 670 : 400); people += b - 500; }
    expect((await house()) - 100000).toBe(-people);                  // coins are conserved: what the people gained is exactly what the reserve lost
  }, 60_000);

  // ---------------------------------------------------------------- the four settlement scenarios, the AI ledger and the reports (0045)
  const aiRows = (id: string) => q(`select seat, ai_name, result, amount from public.rummy_ai_settlements where room_id = $1 order by seat`, [id]);

  it('A. a person wins against Rohan and Asha: the person is credited, the reserve debited, the AI ledger records both computers as LOSS (-100 each), no human wallet is touched for them', async () => {
    await setHouse(1000);
    const r = await room(100, [{ seat: 0, coins: 500 }]);
    await settle(r.id, [0], 3, [], ['', 'Rohan', 'Asha']);
    expect([await bal(r.users[0]!), await house()]).toEqual([670, 830]);
    expect((await aiRows(r.id)).map((x) => [x.ai_name, x.result, Number(x.amount)])).toEqual([['Rohan', 'LOSS', -100], ['Asha', 'LOSS', -100]]);
    expect(Number((await q(`select count(*) n from public.coin_ledger where user_id = $1`, [r.users[0]!]))[0].n)).toBe(1);   // one credit, nothing else
  });

  it('B. a person loses to a computer: the person is debited 100, the reserve credited, the AI ledger records the computer as WIN and the other as LOSS', async () => {
    await setHouse(1000);
    const r = await room(100, [{ seat: 0, coins: 500 }]);
    await settle(r.id, [1], 3, [], ['', 'Rohan', 'Asha']);
    expect([await bal(r.users[0]!), await house()]).toEqual([400, 1100]);
    const ai = await aiRows(r.id);
    expect(ai.map((x) => [x.ai_name, x.result])).toEqual([['Rohan', 'WIN'], ['Asha', 'LOSS']]);
    expect(Number(ai[0]!.amount)).toBe(100);                              // a computer that wins only shares what the person paid; no customer account, no wallet
  });

  it('C. a computer wins against two people: both people pay, the reserve is credited, the AI ledger records the WIN, and no wallet exists for the computer', async () => {
    await setHouse(1000);
    const r = await room(100, [{ seat: 0, coins: 500 }, { seat: 1, coins: 500 }]);
    await settle(r.id, [2], 3, [], ['', '', 'Meera']);
    expect([await bal(r.users[0]!), await bal(r.users[1]!), await house()]).toEqual([400, 400, 1200]);
    expect((await aiRows(r.id)).map((x) => [x.ai_name, x.result, Number(x.amount)])).toEqual([['Meera', 'WIN', 200]]);
    expect(Number((await q(`select count(*) n from public.wallets`))[0].n)).toBe(Number((await q(`select count(*) n from auth.users`))[0].n));   // wallets exist only for real accounts
  });

  it('D. a computer loses: its loss is credited to the reserve side only, and the other people are not charged extra', async () => {
    await setHouse(1000);
    const r = await room(100, [{ seat: 0, coins: 500 }, { seat: 1, coins: 500 }]);   // person 1 wins, person 0 loses, one computer loses
    await settle(r.id, [1], 3, [], ['', '', 'Meera']);
    expect(await bal(r.users[0]!)).toBe(400);                                          // paid the level once, not more because a computer also lost
    expect((await aiRows(r.id)).map((x) => [x.ai_name, x.result, Number(x.amount)])).toEqual([['Meera', 'LOSS', -100]]);
  });

  it('E. the AI ledger and the money ledger cannot be edited or deleted, and settling again adds no rows', async () => {
    await setHouse(1000);
    const r = await room(100, [{ seat: 0, coins: 500 }]);
    await settle(r.id, [0], 3, [], ['', 'Rohan', 'Asha']); await settle(r.id, [0], 3, [], ['', 'Rohan', 'Asha']);
    expect((await aiRows(r.id)).length).toBe(2); expect((await rows(r.id)).length).toBe(2);
    await expect(q(`update public.rummy_ai_settlements set amount = 1 where room_id = $1`, [r.id])).rejects.toThrow(/cannot be changed/);
    await expect(q(`delete from public.rummy_settlements where room_id = $1`, [r.id])).rejects.toThrow(/cannot be changed/);
  });

  it('F. the admin reports reconcile with the ledger: totals, day/week/month buckets and the match history all add up, and the reserve change equals human debits minus human credits', async () => {
    await setHouse(1000000);
    const before = (await q(`select public.rummy_dashboard(500) as d`))[0].d;
    const h0 = await house();
    const a = await room(100, [{ seat: 0, coins: 500 }]); await settle(a.id, [0], 3, [], ['', 'Rohan', 'Asha']);
    const b = await room(100, [{ seat: 0, coins: 500 }, { seat: 1, coins: 500 }]); await settle(b.id, [2], 3, [], ['', '', 'Meera']);
    const d = (await q(`select public.rummy_dashboard(500) as d`))[0].d;
    const dt = (k: string) => Number(d.totals[k]) - Number(before.totals[k]);
    expect(dt('games')).toBe(2); expect(dt('humanWins')).toBe(1); expect(dt('humanLosses')).toBe(2);
    expect(dt('humanCredits')).toBe(170); expect(dt('humanDebits')).toBe(200);
    expect(dt('reserveNet')).toBe(dt('humanDebits') - dt('humanCredits')); expect((await house()) - h0).toBe(dt('reserveNet'));
    expect(Number(d.ai.wins) - Number(before.ai.wins)).toBe(1); expect(Number(d.ai.losses) - Number(before.ai.losses)).toBe(2);
    expect(Number(d.ai.opponents)).toBeGreaterThanOrEqual(3);
    for (const k of ['day', 'week', 'month'] as const) {
      const sum = (f: string) => (d.reports[k] as any[]).reduce((n, r) => n + Number(r[f]), 0);
      expect(sum('humanCredits')).toBe(Number(d.totals.humanCredits)); expect(sum('humanDebits')).toBe(Number(d.totals.humanDebits));
      expect(sum('reserveNet')).toBe(Number(d.totals.reserveNet)); expect(sum('games')).toBe(Number(d.totals.games));
    }
    const m = (d.matches as any[]).find((x) => x.gameId === b.id);
    expect(m.humans.map((x: any) => [x.result, Number(x.amount)])).toEqual([['LOSS', -100], ['LOSS', -100]]);
    expect(m.ai.map((x: any) => [x.name, x.result, Number(x.amount)])).toEqual([['Meera', 'WIN', 200]]); expect(Number(m.reserveNet)).toBe(200);
  });
});
