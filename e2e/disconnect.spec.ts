import './env';
import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { createMatch, type Match } from '../src/game/match';
import { RUMMY_GRACE_MS } from '../src/game/liveness';
import { advanceRummyRooms } from '../src/server/rummy-advance';
import { realRummyDeps } from '../src/server/rummy-deps';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Disconnect protection (migration 0041, NOT applied by Claude: these tests skip themselves until it is). Real database, temporary players, all cleaned up.
//  Rummy:  a person is in a room (the page pings every 5 s) -> the network is cut mid-turn (context.setOffline) -> after 10 s the server sees them as offline ->
//          their turn runs out -> they get ONE +45 s grace ("Reconnecting…") -> (a) network back inside the grace: a "Reconnected" toast within 3 s, no drop;
//          (b) still offline after the grace: auto-drop, logged in disconnect_events.
//  Aviator: a live bet whose owner went offline is cashed out once at the current multiplier (whole coins).
// The worker is not running in a test, so the test calls the same advance function the worker calls (advanceRummyRooms / av_engine_tick).
const loose = supabaseAdmin as any;
const made: string[] = []; const rooms: string[] = [];
type Temp = { id: string; email: string; password: string };
async function makeUser(tag: string): Promise<Temp> {
  const password = randomBytes(18).toString('base64url'); const email = `e2e_test_${Date.now()}_${tag}@example.com`;
  const u = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_${tag}_${Date.now()}` } });
  if (u.error || !u.data.user) throw new Error('could not create a temp player');
  made.push(u.data.user.id);
  await expect.poll(async () => (await loose.from('wallets').select('coins').eq('user_id', u.data.user!.id).maybeSingle()).data?.coins, { timeout: 20_000 }).toBe(100);
  return { id: u.data.user.id, email, password };
}
async function signIn(page: Page, u: Temp) {
  await page.goto('/auth');
  await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
  await page.getByLabel('Email').fill(u.email); await page.getByLabel('Password').fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((x) => !x.pathname.startsWith('/auth'));
}
const migrationApplied = async () => !(await loose.from('player_heartbeats').select('user_id').limit(1)).error;

/** A running match: the person (seat 0, p0) against a computer, the person's turn, their timer ends in `dueInMs`. */
async function runningRoom(host: Temp, dueInMs: number): Promise<string> {
  const j = await loose.rpc('join_social_table', { uid: host.id, room_code: '', room_kind: 'friends', deal_mode: 1, seats: 2, coins: 100, speed: 30 });
  expect(j.error).toBeNull(); const roomId = j.data as string; rooms.push(roomId);
  const m = createMatch(['Player A', 'Computer'], 1, 30);
  const match: Match = { ...m, deadline: Date.now() + dueInMs, table: { ...m.table, turn: 0, phase: 'draw', players: m.table.players.map((p, i) => ({ ...p, bot: i === 1 })) } };
  const v = (await loose.from('rooms').select('version').eq('id', roomId).single()).data.version;
  expect((await loose.rpc('commit_rummy_state', { rid: roomId, expected: v, payload: JSON.parse(JSON.stringify(match)), room_status: 'playing' })).data).toBe(true);
  return roomId;
}
const stored = async (roomId: string): Promise<Match> => (await loose.from('game_state').select('state').eq('room_id', roomId).single()).data.state as Match;
async function setStored(roomId: string, change: (m: Match) => Match) {
  const m = await stored(roomId); const v = (await loose.from('rooms').select('version').eq('id', roomId).single()).data.version;
  expect((await loose.rpc('commit_rummy_state', { rid: roomId, expected: v, payload: JSON.parse(JSON.stringify(change(m))), room_status: 'playing' })).data).toBe(true);
}
const events = async (userId: string) => (((await loose.from('disconnect_events').select('kind,game').eq('user_id', userId).order('id')).data ?? []) as { kind: string; game: string }[]).map((e) => `${e.game}:${e.kind}`);

test.afterEach(async () => {
  for (const r of rooms.splice(0)) { await loose.from('game_state').delete().eq('room_id', r); await loose.from('room_players').delete().eq('room_id', r); await loose.from('rooms').delete().eq('id', r); }
  for (const id of made.splice(0)) { await loose.from('coin_ledger').delete().eq('user_id', id); await supabaseAdmin.auth.admin.deleteUser(id); } // heartbeats and the log go with the player (ON DELETE CASCADE)
});

test.describe('Rummy: network cut mid-turn', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'chromium', 'one browser is enough for this flow'); });
  test('back inside the grace: "Reconnected" within 3 s, no drop, no penalty', async ({ page, context }) => {
    test.skip(!(await migrationApplied()), 'needs migration 0041 (disconnect protection)');
    test.setTimeout(150_000);
    const a = await makeUser('dc1'); const roomId = await runningRoom(a, 60_000);
    await signIn(page, a); await page.goto(`/room/${roomId}`);
    await expect(page.locator('[data-card]')).toHaveCount(13, { timeout: 30_000 });
    await expect.poll(async () => (await loose.from('player_heartbeats').select('last_heartbeat').eq('user_id', a.id).eq('game', 'rummy').maybeSingle()).data?.last_heartbeat ?? null, { timeout: 20_000 }).not.toBeNull(); // the page is pinging

    await context.setOffline(true);                                   // the network is cut in the middle of the turn
    await page.waitForTimeout(12_000);                                // more than 10 s without a ping = offline
    await setStored(roomId, (m) => ({ ...m, deadline: Date.now() - 1_000 })); // their turn runs out
    expect(await advanceRummyRooms(realRummyDeps())).toBeGreaterThanOrEqual(1);   // the worker's tick
    const g = await stored(roomId);
    expect(g.grace).toEqual(['p0']); expect(g.reconnecting).toBe('p0'); expect(g.table.players[0]!.dropped).toBe(false);
    expect(g.deadline).toBeGreaterThan(Date.now() + RUMMY_GRACE_MS - 5_000);   // +45 s

    await context.setOffline(false);                                  // the network is back inside the grace
    const back = Date.now();
    await expect(page.getByText('Reconnected')).toBeVisible({ timeout: 5_000 });
    expect(Date.now() - back).toBeLessThan(4_000);                    // restored within about 3 s
    await expect.poll(async () => Date.now() - Date.parse((await loose.from('player_heartbeats').select('last_heartbeat').eq('user_id', a.id).eq('game', 'rummy').single()).data.last_heartbeat), { timeout: 10_000 }).toBeLessThan(8_000); // pinging again
    await expect(page.locator('[data-card]')).toHaveCount(13, { timeout: 15_000 }); // the same table and hand are back

    // the grace ends while they are online: the normal missed turn, never a drop
    await setStored(roomId, (m) => ({ ...m, deadline: Date.now() - 1_000 }));
    await advanceRummyRooms(realRummyDeps());
    const after = await stored(roomId);
    expect(after.table.players[0]!.dropped).toBe(false); expect(after.missed?.['p0']).toBe(1); expect(after.grace).toEqual(['p0']);
    expect(await events(a.id)).toEqual(['rummy:grace']);              // exactly one grace was logged, no auto-drop
  });

  test('still offline after the grace: the person is auto-dropped and it is logged', async ({ page, context }) => {
    test.skip(!(await migrationApplied()), 'needs migration 0041 (disconnect protection)');
    test.setTimeout(150_000);
    const a = await makeUser('dc2'); const roomId = await runningRoom(a, 60_000);
    await signIn(page, a); await page.goto(`/room/${roomId}`);
    await expect(page.locator('[data-card]')).toHaveCount(13, { timeout: 30_000 });
    await expect.poll(async () => (await loose.from('player_heartbeats').select('last_heartbeat').eq('user_id', a.id).eq('game', 'rummy').maybeSingle()).data?.last_heartbeat ?? null, { timeout: 20_000 }).not.toBeNull();

    await context.setOffline(true); await page.waitForTimeout(12_000);
    await setStored(roomId, (m) => ({ ...m, deadline: Date.now() - 1_000 }));
    await advanceRummyRooms(realRummyDeps());                         // the grace
    expect((await stored(roomId)).grace).toEqual(['p0']);
    await setStored(roomId, (m) => ({ ...m, deadline: Date.now() - 1_000 })); // the grace ran out and nobody came back
    await advanceRummyRooms(realRummyDeps());
    const end = await stored(roomId);
    expect(end.table.players[0]!.dropped).toBe(true); expect(end.table.players[0]!.left).toBeFalsy();   // a drop, not an auto-played move
    expect(await events(a.id)).toEqual(['rummy:grace', 'rummy:auto_drop']);
    await advanceRummyRooms(realRummyDeps());                         // a repeat tick changes nothing
    expect(await events(a.id)).toEqual(['rummy:grace', 'rummy:auto_drop']);
  });
});

test('Aviator: a live bet whose owner went offline is cashed out once, at the current multiplier, in whole coins', async () => {
  test.skip(!(await migrationApplied()), 'needs migration 0041 (disconnect protection)');
  test.setTimeout(150_000);
  const a = await makeUser('dc3');
  const url = process.env['SUPABASE_URL']!; const key = process.env['SUPABASE_PUBLISHABLE_KEY'] ?? process.env['VITE_SUPABASE_PUBLISHABLE_KEY']!;
  const client = createClient(url, key, { auth: { persistSession: false } });
  expect((await client.auth.signInWithPassword({ email: a.email, password: a.password })).error).toBeNull();
  expect((await client.rpc('av_ensure_player', { p_name: 'e2e_av' })).error).toBeNull();
  expect((await client.rpc('av_confirm_age')).error).toBeNull();
  const tick = () => loose.rpc('av_engine_tick', { p_wait: true });
  const wallet = async () => Number((await loose.from('wallets').select('coins').eq('user_id', a.id).single()).data.coins);

  let bet: any = null;
  for (let attempt = 0; attempt < 4 && !(bet && bet.status === 'cashed_out'); attempt++) {   // a round can crash at once; then try the next one
    await tick();
    const placed = await client.rpc('av_place_bet', { p_panel: 1, p_amount: 10 });          // no auto cash-out: it rides until something cashes it out
    if (placed.error) { await new Promise((r) => setTimeout(r, 1500)); continue; }
    await loose.from('player_heartbeats').upsert({ user_id: a.id, game: 'aviator', ref: null, last_heartbeat: new Date(Date.now() - 30_000).toISOString() }, { onConflict: 'user_id,game' }); // the browser went quiet 30 s ago
    for (let i = 0; i < 60; i++) {                                                           // the worker ticks every second
      await tick();
      bet = (await loose.from('av_bets').select('id,amount,status,payout,cashout_multiplier').eq('user_id', a.id).order('created_at', { ascending: false }).limit(1)).data[0];
      if (bet && bet.status !== 'active') break;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  expect(bet.status).toBe('cashed_out');
  const mult = Number(bet.cashout_multiplier); expect(mult).toBeGreaterThanOrEqual(1);
  expect(Number(bet.payout)).toBe(Math.floor(Number(bet.amount) * mult));                    // whole coins, rounded down
  const cash = (await loose.from('av_cashouts').select('kind,payout').eq('bet_id', bet.id)).data as { kind: string; payout: number }[];
  expect(cash).toHaveLength(1); expect(cash[0]!.kind).toBe('offline');
  const credited = await wallet();
  expect(credited).toBe(100 - Number(bet.amount) + Number(bet.payout));
  for (let i = 0; i < 4; i++) { await tick(); await new Promise((r) => setTimeout(r, 400)); }   // more ticks: nothing is paid twice
  expect(await wallet()).toBe(credited);
  expect(((await loose.from('av_cashouts').select('id').eq('bet_id', bet.id)).data ?? []).length).toBe(1);
  expect((await loose.from('coin_ledger').select('amount').eq('user_id', a.id).eq('reference', `av-win:${bet.id}`)).data).toHaveLength(1);
  expect((await events(a.id)).filter((e) => e === 'aviator:auto_cashout')).toHaveLength(1);
});
