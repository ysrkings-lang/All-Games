import './env';
import { test, expect, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { applyAction, forfeitPlayer } from '../src/game/actions';
import { createMatch, matchOver, matchWinners } from '../src/game/match';
import { settleCoins } from '../src/game/coin-settlement';
import { RUMMY_COIN_STAKES } from '../src/game/social-policy';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Rummy coin stakes ON: coins move ONLY between real people (migrations 0027 + 0034; from 0038 on, 10% of the total stakes goes to the house account). A FINISHED match is stored for a friends room and the page is
// opened (that is when the server settles).
//  - 25-coin table, 2 people: the loser loses 25 and the OTHER PERSON receives it, once. With the platform fee (0038) the winner gains 20 and the house gets 5.
//  - a person who DROPS pays a flat 20 coins at any level (here the 25 table). With the fee the other person gains 16 and the house gets 4.
// The expected numbers come from settleCoins (the model of the SQL) when the house account exists, and are the old no-fee numbers when it does not.
//  - one person against a computer: nothing moves, win or lose.
// Temporary players, rooms and ledger rows are deleted afterwards.
const loose = supabaseAdmin as any;
type Temp = { id: string; email: string; password: string };
const made: string[] = []; const rooms: string[] = [];
const feeOn = async () => !(await loose.from('house_wallet').select('coins').eq('id', 1).maybeSingle()).error;
/** What the winner gains (and what the house gets) for 2 people at `level`; `dropped` = the loser dropped. */
const expected = (on: boolean, level: number, dropped: boolean) => {
  const loserPays = Math.min(dropped ? 20 : level, 100);
  if (!on) return { gain: loserPays, house: 0, loserPays };
  const m = settleCoins(level, [{ human: true, balance: 100 }, { human: true, balance: 100, dropped }], [0]);
  return { gain: m.deltas[0]!, house: m.fee, loserPays };
};
async function makeUser(tag: string): Promise<Temp> {
  const password = randomBytes(18).toString('base64url'); const email = `e2e_test_${Date.now()}_${tag}@example.com`;
  const u = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_${tag}_${Date.now()}` } });
  if (u.error || !u.data.user) throw new Error('could not create a temp player');
  made.push(u.data.user.id);
  await expect.poll(async () => (await loose.from('wallets').select('coins').eq('user_id', u.data.user!.id).maybeSingle()).data?.coins, { timeout: 20_000 }).toBe(100);
  return { id: u.data.user.id, email, password };
}
const coins = async (id: string) => Number((await loose.from('wallets').select('coins').eq('user_id', id).single()).data.coins);
const rummyRows = async (id: string) => (await loose.from('coin_ledger').select('amount,reference').eq('user_id', id).like('reference', 'rummy-%')).data as { amount: number; reference: string }[];
async function signIn(page: Page, u: Temp) {
  await page.goto('/auth');
  await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
  await page.getByLabel('Email').fill(u.email); await page.getByLabel('Password').fill(u.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((x) => !x.pathname.startsWith('/auth'));
}
async function room(host: Temp, guest: Temp | null, level: number): Promise<string> {
  const j = await loose.rpc('join_social_table', { uid: host.id, room_code: '', room_kind: 'friends', deal_mode: 1, seats: 2, coins: level, speed: 30 });
  expect(j.error).toBeNull(); const roomId = j.data as string; rooms.push(roomId);
  if (guest) {
    const code = (await loose.from('rooms').select('code').eq('id', roomId).single()).data.code;
    expect((await loose.rpc('join_social_table', { uid: guest.id, room_code: code, room_kind: 'friends', deal_mode: 1, seats: 2, coins: level, speed: 30 })).error).toBeNull();
  }
  return roomId;
}
async function storeFinished(roomId: string, bots: boolean[], loserId: 'p0' | 'p1') {
  const v = (await loose.from('rooms').select('version').eq('id', roomId).single()).data.version;
  const m0 = createMatch(['Player A', bots[1] ? 'Computer' : 'Player B'], 1, 30);
  m0.table.players = m0.table.players.map((p, i) => ({ ...p, bot: bots[i] ?? false }));
  const finished = forfeitPlayer(m0, loserId, Date.now() + 30_000);
  expect(matchOver(finished)).toBe(true); expect(matchWinners(finished)).toEqual([loserId === 'p0' ? 'p1' : 'p0']);
  expect((await loose.rpc('commit_rummy_state', { rid: roomId, expected: v, payload: JSON.parse(JSON.stringify(finished)), room_status: 'finished' })).data).toBe(true);
}
async function storeDropped(roomId: string) {
  const v = (await loose.from('rooms').select('version').eq('id', roomId).single()).data.version;
  const m0 = createMatch(['Player A', 'Player B'], 1, 30);
  m0.table.players = m0.table.players.map((p) => ({ ...p, bot: false })); m0.table.turn = 1;       // it is B's turn: B drops
  const finished = applyAction(m0, 1, { type: 'drop' });
  expect(matchOver(finished)).toBe(true); expect(matchWinners(finished)).toEqual(['p0']); expect(finished.table.players[1]?.dropped).toBe(true);
  expect((await loose.rpc('commit_rummy_state', { rid: roomId, expected: v, payload: JSON.parse(JSON.stringify(finished)), room_status: 'finished' })).data).toBe(true);
}
test.afterEach(async () => {
  for (const r of rooms.splice(0)) {
    // a test's platform fee must not stay in the real house account
    const h = await loose.from('house_ledger').select('amount').eq('reference', `rummy-fee:${r}`).maybeSingle();
    if (h.data) { await loose.from('house_ledger').delete().eq('reference', `rummy-fee:${r}`); const cur = Number((await loose.from('house_wallet').select('coins').eq('id', 1).single()).data.coins); await loose.from('house_wallet').update({ coins: Math.max(0, cur - Number(h.data.amount)) }).eq('id', 1); }
    await loose.from('game_state').delete().eq('room_id', r); await loose.from('room_players').delete().eq('room_id', r); await loose.from('rooms').delete().eq('id', r); }
  for (const id of made.splice(0)) { await loose.from('coin_ledger').delete().eq('user_id', id); await supabaseAdmin.auth.admin.deleteUser(id); }
});

test('25-coin table, 2 people: the loser loses 25 and the other person receives it, once', async ({ page }) => {
  test.skip(!RUMMY_COIN_STAKES, 'RUMMY_COIN_STAKES is switched off');
  test.setTimeout(150_000);
  const a = await makeUser('a'); const b = await makeUser('b');
  const on = await feeOn(); const e = expected(on, 25, false);
  const roomId = await room(a, b, 25);                       // seat 0 = A, seat 1 = B
  await storeFinished(roomId, [false, false], 'p1');          // B leaves/loses, A wins
  expect([await coins(a.id), await coins(b.id)]).toEqual([100, 100]);   // nothing moves until the server settles
  await signIn(page, a);
  await page.goto(`/room/${roomId}`);
  await expect(page.getByTestId('coin-result')).toContainText(`+${e.gain} coins`, { timeout: 60_000 });
  await expect(page.getByTestId('coin-result')).toContainText(`balance ${100 + e.gain} coins`);
  expect([await coins(a.id), await coins(b.id)]).toEqual([100 + e.gain, 100 - e.loserPays]);
  expect(await rummyRows(a.id)).toEqual([{ amount: e.gain, reference: `rummy-win:${roomId}:${a.id}` }]);
  expect(await rummyRows(b.id)).toEqual([{ amount: -e.loserPays, reference: `rummy-loss:${roomId}:${b.id}` }]);
  if (on) expect((await loose.from('house_ledger').select('amount').eq('reference', `rummy-fee:${roomId}`)).data).toEqual([{ amount: e.house }]);
  await page.reload();                                        // settling again changes nothing
  await expect(page.getByTestId('coin-result')).toContainText(`+${e.gain} coins`, { timeout: 60_000 });
  expect([await coins(a.id), await coins(b.id)]).toEqual([100 + e.gain, 100 - e.loserPays]);
  if (on) expect((await loose.from('house_ledger').select('id').eq('reference', `rummy-fee:${roomId}`)).data).toHaveLength(1);
  expect(await rummyRows(a.id)).toHaveLength(1); expect(await rummyRows(b.id)).toHaveLength(1);
});

test('a drop costs 20 coins at the 25 table: the person who drops pays 20, the other person gains the rest after the fee, once', async ({ page }) => {
  test.skip(!RUMMY_COIN_STAKES, 'RUMMY_COIN_STAKES is switched off');
  test.setTimeout(150_000);
  const a = await makeUser('da'); const b = await makeUser('db');
  const on = await feeOn(); const e = expected(on, 25, true);
  const roomId = await room(a, b, 25);
  await storeDropped(roomId);
  await signIn(page, a);
  await page.goto(`/room/${roomId}`);
  await expect(page.getByTestId('coin-result')).toContainText(`+${e.gain} coins`, { timeout: 60_000 });
  expect([await coins(a.id), await coins(b.id)]).toEqual([100 + e.gain, 100 - e.loserPays]);
  expect(e.loserPays).toBe(20);
  expect(await rummyRows(a.id)).toEqual([{ amount: e.gain, reference: `rummy-win:${roomId}:${a.id}` }]);
  expect(await rummyRows(b.id)).toEqual([{ amount: -20, reference: `rummy-loss:${roomId}:${b.id}` }]);
  if (on) expect((await loose.from('house_ledger').select('amount').eq('reference', `rummy-fee:${roomId}`)).data).toEqual([{ amount: e.house }]);
  await page.reload();
  await expect(page.getByTestId('coin-result')).toContainText(`+${e.gain} coins`, { timeout: 60_000 });
  expect([await coins(a.id), await coins(b.id)]).toEqual([100 + e.gain, 100 - e.loserPays]);
});

for (const outcome of ['win', 'loss'] as const) {
  test(`one person against a computer: a ${outcome} moves nothing`, async ({ page }) => {
    test.skip(!RUMMY_COIN_STAKES, 'RUMMY_COIN_STAKES is switched off');
    test.setTimeout(150_000);
    const a = await makeUser('c'); const roomId = await room(a, null, 100);
    await storeFinished(roomId, [false, true], outcome === 'win' ? 'p1' : 'p0');   // win: the computer forfeits; loss: the person forfeits
    await signIn(page, a);
    await page.goto(`/room/${roomId}`);
    await expect(page.getByText('Match complete')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('coin-result')).toHaveCount(0);
    expect(await coins(a.id)).toBe(100);
    expect(await rummyRows(a.id)).toEqual([]);
  });
}
