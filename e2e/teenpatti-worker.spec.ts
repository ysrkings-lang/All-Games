import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { TP_WORKER_HEADER, workerToken } from '../src/features/teenpatti/timeouts.server';
import { TP_GRACE_MS } from '../src/game/liveness';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Teen Patti turn timers run by the WORKER (no browser needed). Needs migration 0041 (heartbeats and the grace log); skips until it is applied.
// A real round is built in the database (a table, one person and two computers, a running round whose timer has run out) and the same endpoint the worker
// calls (POST /api/tp-timeouts) is called here. Everything is deleted afterwards.
//   offline person (no heartbeat for 30 s): the first timeout gives ONE +30 s grace, the next packs them and logs auto_pack; nothing is bet for them
//   online person who is just idle: packed at the deadline as before (no grace)   |   a computer's turn is left alone   |   strangers get a 404
const loose = supabaseAdmin as any;
const made: string[] = []; const tables: string[] = [];
test.beforeEach(({}, info) => { test.skip(info.project.name !== 'chromium', 'one browser is enough: this tests the server'); });

async function makeUser(tag: string) {
  const u = await supabaseAdmin.auth.admin.createUser({ email: `e2e_test_${Date.now()}_${tag}@example.com`, password: randomBytes(18).toString('base64url'), email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_${tag}_${Date.now()}` } });
  if (u.error || !u.data.user) throw new Error('could not create a temp player');
  made.push(u.data.user.id); return u.data.user.id;
}
/** A table with the person at seat 0 and computers at seats 1 and 2; a playing round whose turn belongs to `turn` and whose timer ended `lateSec` seconds ago. */
async function setup(userId: string, opts: { turn: number; lateSec: number }) {
  const mode = (await loose.from('tp_modes').select('id').limit(1)).data[0].id as string;
  const t = await loose.from('tp_tables').insert({ name: `e2e-worker-${Date.now()}`, mode_id: mode, is_private: true, room_code: randomBytes(3).toString('hex').toUpperCase(), status: 'playing', turn_seconds: 25 }).select('id').single();
  expect(t.error).toBeNull(); const tableId = t.data.id as string; tables.push(tableId);
  // every row has the same keys: a bulk insert with different keys would send NULL for the missing ones
  const seats = [{ table_id: tableId, seat_index: 0, user_id: userId, is_bot: false, bot_name: null, status: 'playing', total_bet: 100 }, { table_id: tableId, seat_index: 1, user_id: null, is_bot: true, bot_name: 'E2E Rohan', status: 'playing', total_bet: 100 }, { table_id: tableId, seat_index: 2, user_id: null, is_bot: true, bot_name: 'E2E Meera', status: 'playing', total_bet: 100 }];
  expect((await loose.from('tp_seats').insert(seats)).error).toBeNull();
  const r = await loose.from('tp_rounds').insert({ table_id: tableId, mode_id: mode, round_number: 1, boot_amount: 100, current_stake: 100, pot: 300, dealer_seat: 0, current_turn_seat: opts.turn, turn_deadline_at: new Date(Date.now() - opts.lateSec * 1000).toISOString(), status: 'playing', seed_hash: 'e2e', version: 0 }).select('id').single();
  expect(r.error).toBeNull(); const roundId = r.data.id as string;
  await loose.from('tp_tables').update({ current_round_id: roundId }).eq('id', tableId);
  return { tableId, roundId };
}
const seat0 = async (tableId: string) => (await loose.from('tp_seats').select('status,last_action').eq('table_id', tableId).eq('seat_index', 0).single()).data as { status: string; last_action: string | null };
const round = async (roundId: string) => (await loose.from('tp_rounds').select('current_turn_seat,turn_deadline_at,version,status').eq('id', roundId).single()).data as { current_turn_seat: number; turn_deadline_at: string; version: number; status: string };
const events = async (userId: string) => (((await loose.from('disconnect_events').select('kind,game').eq('user_id', userId).order('id')).data ?? []) as { kind: string; game: string }[]).map((e) => `${e.game}:${e.kind}`);
const heartbeat = (userId: string, agoSec: number) => loose.from('player_heartbeats').upsert({ user_id: userId, game: 'teenpatti', ref: null, last_heartbeat: new Date(Date.now() - agoSec * 1000).toISOString() }, { onConflict: 'user_id,game' });
const lateAgain = (roundId: string) => loose.from('tp_rounds').update({ turn_deadline_at: new Date(Date.now() - 5_000).toISOString() }).eq('id', roundId);
const tick = (request: any) => request.post('/api/tp-timeouts', { headers: { [TP_WORKER_HEADER]: workerToken(process.env['SUPABASE_SERVICE_ROLE_KEY']!) } });

test.afterEach(async () => {
  for (const t of tables.splice(0)) await loose.from('tp_tables').delete().eq('id', t);   // seats, rounds and events go with the table
  for (const id of made.splice(0)) await supabaseAdmin.auth.admin.deleteUser(id);        // heartbeats and the disconnect log go with the player
});
const applied = async () => !(await loose.from('player_heartbeats').select('user_id').limit(1)).error;

test('an OFFLINE person: one +30 s grace, then packed by the worker; nothing is bet; both are logged', async ({ request }) => {
  test.skip(!(await applied()), 'needs migration 0041'); test.setTimeout(90_000);
  const u = await makeUser('tw1'); const { tableId, roundId } = await setup(u, { turn: 0, lateSec: 5 });
  await heartbeat(u, 30);                                                    // the browser went quiet 30 s ago
  const before = await round(roundId);

  expect((await tick(request)).status()).toBe(200);                          // the worker's tick: the timer ran out
  expect((await seat0(tableId)).status).toBe('playing');                     // NOT packed: the grace
  const g = await round(roundId);
  expect(g.current_turn_seat).toBe(0);
  const left = Date.parse(g.turn_deadline_at) - Date.now(); expect(left).toBeGreaterThan(TP_GRACE_MS - 12_000); expect(left).toBeLessThanOrEqual(TP_GRACE_MS + 2_000);   // +30 s
  expect(g.version).toBeGreaterThan(before.version);
  expect(await events(u)).toEqual(['teenpatti:grace']);

  await tick(request);                                                       // not due any more: nothing happens
  expect((await seat0(tableId)).status).toBe('playing'); expect(await events(u)).toEqual(['teenpatti:grace']);

  await lateAgain(roundId);                                                  // the grace ran out and nobody came back
  expect((await tick(request)).status()).toBe(200);
  expect(await seat0(tableId)).toEqual({ status: 'packed', last_action: 'Timed Out' });   // packed, no bet, no raise
  expect((await round(roundId)).current_turn_seat).not.toBe(0);              // the turn moved on
  expect(await events(u)).toEqual(['teenpatti:grace', 'teenpatti:auto_pack']);
  const total = (await loose.from('tp_seats').select('total_bet').eq('table_id', tableId).eq('seat_index', 0).single()).data.total_bet;
  expect(Number(total)).toBe(100);                                           // their stake is unchanged: the worker bets nothing for anybody
  expect(Number((await loose.from('tp_rounds').select('pot').eq('id', roundId).single()).data.pot)).toBe(300);

  await tick(request); await tick(request);                                  // repeat ticks change nothing
  expect(await events(u)).toEqual(['teenpatti:grace', 'teenpatti:auto_pack']); expect((await seat0(tableId)).status).toBe('packed');
});

test('an ONLINE person who is just idle is packed at the deadline as before (no grace), and a person with no heartbeat at all too', async ({ request }) => {
  test.skip(!(await applied()), 'needs migration 0041'); test.setTimeout(60_000);
  const a = await makeUser('tw2'); const b = await makeUser('tw3');
  const A = await setup(a, { turn: 0, lateSec: 5 }); await heartbeat(a, 1);           // pinging right now
  const B = await setup(b, { turn: 0, lateSec: 5 });                                  // never pinged
  expect((await tick(request)).status()).toBe(200);
  expect((await seat0(A.tableId)).status).toBe('packed'); expect(await events(a)).toEqual([]);
  expect((await seat0(B.tableId)).status).toBe('packed'); expect(await events(b)).toEqual([]);
});

test('a computer\'s turn is left alone, and a turn that has not run out is not touched', async ({ request }) => {
  test.skip(!(await applied()), 'needs migration 0041'); test.setTimeout(60_000);
  const u = await makeUser('tw4');
  const bot = await setup(u, { turn: 1, lateSec: 30 });                               // a computer's turn, long overdue
  const fresh = await setup(await makeUser('tw5'), { turn: 0, lateSec: -20 });         // a person's turn with 20 s left
  const botBefore = await round(bot.roundId); const freshBefore = await round(fresh.roundId);
  await tick(request);
  expect(await round(bot.roundId)).toEqual(botBefore); expect((await seat0(bot.tableId)).status).toBe('playing');
  expect(await round(fresh.roundId)).toEqual(freshBefore); expect((await seat0(fresh.tableId)).status).toBe('playing');
});

test('strangers cannot trigger it: no token, a wrong token, or a call that came through the proxy all get 404 and change nothing', async ({ request }) => {
  test.skip(!(await applied()), 'needs migration 0041'); test.setTimeout(60_000);
  const u = await makeUser('tw6'); const { tableId } = await setup(u, { turn: 0, lateSec: 5 });
  const good = workerToken(process.env['SUPABASE_SERVICE_ROLE_KEY']!);
  expect((await request.post('/api/tp-timeouts')).status()).toBe(404);
  expect((await request.post('/api/tp-timeouts', { headers: { [TP_WORKER_HEADER]: 'guess' } })).status()).toBe(404);
  expect((await request.post('/api/tp-timeouts', { headers: { [TP_WORKER_HEADER]: good, 'x-forwarded-for': '203.0.113.9' } })).status()).toBe(404);
  const get = await request.get('/api/tp-timeouts');   // a plain GET is not the endpoint: the normal app page comes back, never the JSON answer, and nothing runs
  expect(get.headers()['content-type'] ?? '').not.toContain('json');
  expect((await seat0(tableId)).status).toBe('playing');
});
