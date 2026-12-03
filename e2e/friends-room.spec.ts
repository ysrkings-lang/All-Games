import './env';
import { test, expect, type Page, type BrowserContext, type Browser } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Private friends rooms, end to end: the host creates a room, a second player joins by the code from the lobby, both see each other in the
// waiting room, the host starts, and the table opens for both. Also: no 3rd player in a 2-seat room, and private rooms never join public matchmaking.
// Tests marked "needs migration 0019" run only with E2E_MIGRATION_0019=1 after the migration is applied.
// Temporary players (with the e2e_test_ prefix) and their rooms are deleted at the end. Secrets are never printed.
const NEEDS_0019 = process.env['E2E_MIGRATION_0019'] === '1';
const loose = supabaseAdmin as any;
const stamp = Date.now();

interface Temp { id: string; email: string; password: string; ctx?: BrowserContext; page?: Page }
const users: Temp[] = [];
async function makeUser(label: string): Promise<Temp> {
  const password = randomBytes(18).toString('base64url');
  const tag = randomBytes(3).toString('hex');
  const email = `e2e_test_${stamp}_${tag}_${label}@example.com`;
  const r = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_test_${stamp}_${tag}_${label}` } });
  if (r.error || !r.data.user) throw new Error('could not create a temp player');
  const u = { id: r.data.user.id, email, password };
  users.push(u);
  return u;
}
async function hydrated(page: Page) {
  await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
}
async function signedIn(browser: Browser, u: Temp): Promise<Page> {
  u.ctx = await browser.newContext();
  u.page = await u.ctx.newPage();
  await u.page.goto('/auth'); await hydrated(u.page);
  await u.page.getByLabel('Email').fill(u.email); await u.page.getByLabel('Password').fill(u.password);
  await u.page.getByRole('button', { name: 'Sign in' }).click();
  await u.page.waitForURL((url) => !url.pathname.startsWith('/auth'));
  return u.page;
}
const aliasOf = async (id: string) => (await loose.from('player_aliases').select('alias').eq('user_id', id).maybeSingle()).data?.alias as string | undefined;
async function createRoomRpc(host: Temp, seats: 2 | 4 | 6 = 2): Promise<string> {
  const r = await loose.rpc('join_social_table', { uid: host.id, room_code: '', room_kind: 'friends', deal_mode: 1, seats, coins: 100, speed: 30 });
  if (r.error) throw new Error(`could not create a room: ${r.error.message}`);
  return r.data as string;
}

test.afterEach(async () => {
  // Order matters: every player's session history points at the rooms they joined, so all of those go first; then the rooms (they cascade to
  // seats and game state), then the rest, then the players. Only players whose name starts with e2e_test_ are ever deleted.
  const batch = users.splice(0);
  for (const u of batch) await u.ctx?.close();
  const ids: string[] = [];
  for (const u of batch) {
    const prof = await supabaseAdmin.from('profiles').select('display_name').eq('id', u.id).maybeSingle();
    if (prof.data?.display_name?.startsWith('e2e_test_')) ids.push(u.id);
  }
  const problems: string[] = [];
  const step = async (name: string, run: () => PromiseLike<{ error: { message: string } | null }>) => { const r = await run(); if (r.error) problems.push(`${name}: ${r.error.message.slice(0, 80)}`); };
  await step('session history', () => supabaseAdmin.from('player_session_history').delete().in('user_id', ids));
  await step('rooms', () => supabaseAdmin.from('rooms').delete().in('host_id', ids));
  await step('seats', () => supabaseAdmin.from('room_players').delete().in('user_id', ids));
  for (const table of ['player_restrictions', 'player_session_limits', 'player_aliases']) await step(table, () => loose.from(table).delete().in('user_id', ids));
  for (const id of ids) await step('user', () => supabaseAdmin.auth.admin.deleteUser(id));
  console.log(problems.length ? `[cleanup] problems: ${problems.join(' | ')}` : `[cleanup] ${ids.length} temp players and their rooms deleted`);
});

test('host creates a room, a friend joins by code from the lobby, both see each other, host starts, the table opens for both', async ({ browser }) => {
  test.setTimeout(120_000);
  const host = await makeUser('host'), guest = await makeUser('guest'), third = await makeUser('third');
  const hp = await signedIn(browser, host);
  const gp = await signedIn(browser, guest);

  // Host: Friends room page, default table (the lowest level, 100 coins), create.
  await hp.goto('/friends');
  await expect(hp.getByTestId('room-level')).toBeVisible({ timeout: 30_000 });
  await hp.getByTestId('create-room').click();
  await expect(hp.getByTestId('room-code')).toBeVisible({ timeout: 30_000 });
  const code = (await hp.getByTestId('room-code').innerText()).trim();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  const roomId = hp.url().split('/room/')[1]!;
  await expect(hp.getByTestId('waiting-seats')).toContainText('Empty');
  await expect(hp.getByText(/1 \/ 2 players/)).toBeVisible();
  await expect(hp.getByTestId('start-game')).toBeDisabled(); // host alone: not yet
  await expect(hp.getByRole('button', { name: /WhatsApp/ })).toBeVisible();
  await expect(hp.getByRole('button', { name: /Copy link/ })).toBeVisible();

  // Friend: types the code in the lobby's "Join room" box.
  await gp.goto('/rummy');
  // Wait until the lobby form is live (typing before that would be wiped when the page finishes loading).
  await gp.waitForFunction(() => { const f = document.querySelector('[data-testid="join-room-box"]'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
  await gp.getByTestId('lobby-room-code').fill(code.toLowerCase());
  await gp.getByTestId('lobby-join-room').click();
  await gp.waitForURL(`**/room/${roomId}`, { timeout: 60_000 });

  // Both see each other in the waiting room (table aliases are what other players see).
  const [ha, ga] = [await aliasOf(host.id), await aliasOf(guest.id)];
  expect(ha && ga).toBeTruthy();
  for (const page of [hp, gp]) {
    await expect(page.getByText(/2 \/ 2 players/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('waiting-seats')).toContainText(ha!);
    await expect(page.getByTestId('waiting-seats')).toContainText(ga!);
  }
  await expect(gp.getByTestId('start-game')).toHaveCount(0); // only the host can start
  await expect(gp.getByText('Waiting for the host to start.')).toBeVisible();

  // The room is full: a third player cannot take a seat (enforced by the server).
  const full = await loose.rpc('join_social_table', { uid: third.id, room_code: code, room_kind: 'friends', deal_mode: 1, seats: 2, coins: 100, speed: 30 });
  expect(full.error?.message).toMatch(/full/i);
  expect((await loose.from('room_players').select('user_id', { count: 'exact', head: true }).eq('room_id', roomId)).count).toBe(2);

  // Private rooms never appear in public matchmaking: the same table in "online" matchmaking gives the third player a different, public room.
  const pub = await loose.rpc('join_social_table', { uid: third.id, room_code: '', room_kind: 'online', deal_mode: 1, seats: 2, coins: 100, speed: 30 });
  expect(pub.error).toBeNull();
  expect(pub.data).not.toBe(roomId);
  expect((await loose.from('rooms').select('kind').eq('id', pub.data).single()).data.kind).toBe('online');
  expect((await loose.from('room_players').select('user_id', { count: 'exact', head: true }).eq('room_id', roomId)).count).toBe(2);

  // Host starts: the table opens for both.
  await hp.getByTestId('start-game').click();
  for (const page of [hp, gp]) {
    await expect(page.getByTestId('hand')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('opponent-seat')).toHaveCount(1);
  }
  expect((await loose.from('rooms').select('status').eq('id', roomId).single()).data.status).toBe('playing');
});

test('the host fills the empty seats with computer players and starts alone', async ({ browser }) => {
  test.setTimeout(90_000);
  const host = await makeUser('host');
  const roomId = await createRoomRpc(host, 4);
  const hp = await signedIn(browser, host);
  await hp.goto(`/room/${roomId}`);
  await expect(hp.getByText(/1 \/ 4 players · 3 seats left/)).toBeVisible({ timeout: 30_000 });
  await expect(hp.getByTestId('start-game')).toBeDisabled();
  await hp.getByTestId('fill-bots').check();
  await expect(hp.getByTestId('start-game')).toBeEnabled();
  await hp.getByTestId('start-game').click();
  await expect(hp.getByTestId('hand')).toBeVisible({ timeout: 60_000 });
  await expect(hp.getByTestId('opponent-seat')).toHaveCount(3);
  await expect(hp.getByTestId('opponent-seat').filter({ hasText: 'AI' })).toHaveCount(3);
  // The computers talk in the table chat (the Chat button is where it always was), each line with an AI tag.
  await expect(hp.getByRole('button', { name: 'Open chat' })).toContainText(/\(\d+\)/, { timeout: 30_000 });
  await hp.getByRole('button', { name: 'Open chat' }).click();
  await expect(hp.locator('[data-kind="ai"]').first().getByTestId('chat-ai-tag')).toHaveText('AI');
});

test.describe('needs migration 0019', () => {
  test.skip(!NEEDS_0019, 'needs migration 0019 (set E2E_MIGRATION_0019=1 after applying it)');

  test('room codes use the safe alphabet and are unique among active rooms; "Need X coins" when the wallet is too low', async ({ browser }) => {
    test.setTimeout(90_000);
    const host = await makeUser('host'), guest = await makeUser('guest');
    const roomId = await createRoomRpc(host);
    const code = (await loose.from('rooms').select('code').eq('id', roomId).single()).data.code as string;
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(code).not.toMatch(/[01OI]/);
    const active = await loose.from('rooms').select('code').in('status', ['waiting', 'playing']);
    expect(new Set(active.data.map((r: any) => r.code)).size).toBe(active.data.length);
    // Wallet check: below the table level the invite shows "Need 100 coins", and nobody is seated.
    await supabaseAdmin.from('wallets').update({ coins: 50 }).eq('user_id', guest.id);
    const gp = await signedIn(browser, guest);
    await gp.goto(`/invite/${code}`);
    await expect(gp.getByRole('alert')).toContainText('Need 100 coins', { timeout: 30_000 });
    expect((await loose.from('room_players').select('user_id', { count: 'exact', head: true }).eq('room_id', roomId).eq('user_id', guest.id)).count).toBe(0);
  });

  test('when the host leaves, the next player becomes host and the seats close up; an empty room closes', async ({ browser }) => {
    test.setTimeout(90_000);
    const host = await makeUser('host'), guest = await makeUser('guest');
    const roomId = await createRoomRpc(host);
    const code = (await loose.from('rooms').select('code').eq('id', roomId).single()).data.code as string;
    const j = await loose.rpc('join_social_table', { uid: guest.id, room_code: code, room_kind: 'friends', deal_mode: 1, seats: 2, coins: 100, speed: 30 });
    expect(j.error).toBeNull();
    const hp = await signedIn(browser, host), gp = await signedIn(browser, guest);
    await hp.goto(`/room/${roomId}`); await gp.goto(`/room/${roomId}`);
    await expect(gp.getByText('Waiting for the host to start.')).toBeVisible({ timeout: 30_000 });
    await hp.getByTestId('leave-room').click();
    await hp.waitForURL((u) => u.pathname === '/', { timeout: 30_000 });
    // The guest is now the host (Start appears for them) and sits in seat 1.
    await expect(gp.getByTestId('start-game')).toBeVisible({ timeout: 30_000 });
    const room = await loose.from('rooms').select('host_id,status').eq('id', roomId).single();
    expect(room.data.host_id).toBe(guest.id);
    const seats = await loose.from('room_players').select('user_id,seat').eq('room_id', roomId);
    expect(seats.data).toEqual([{ user_id: guest.id, seat: 0 }]);
    // The last player leaves: the room closes and its code stops working.
    await gp.getByTestId('leave-room').click();
    await gp.waitForURL((u) => u.pathname === '/', { timeout: 30_000 });
    expect((await loose.from('rooms').select('status').eq('id', roomId).single()).data.status).toBe('finished');
  });

  test('a room idle for 30 minutes expires: its code stops working', async () => {
    const host = await makeUser('host'), guest = await makeUser('guest');
    const roomId = await createRoomRpc(host);
    const code = (await loose.from('rooms').select('code').eq('id', roomId).single()).data.code as string;
    await loose.from('rooms').update({ last_active_at: new Date(Date.now() - 31 * 60_000).toISOString() }).eq('id', roomId);
    const joined = await loose.rpc('join_social_table', { uid: guest.id, room_code: code, room_kind: 'friends', deal_mode: 1, seats: 2, coins: 100, speed: 30 });
    expect(joined.error?.message).toMatch(/not found|expired/i);
    expect((await loose.rpc('expire_idle_rooms')).error).toBeNull();
    expect((await loose.from('rooms').select('status').eq('id', roomId).single()).data.status).toBe('finished');
  });
});
