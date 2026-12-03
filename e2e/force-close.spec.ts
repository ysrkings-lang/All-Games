import './env';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Force close check: an admin closes a TEMPORARY waiting room that a temporary player hosts.
// Needs E2E_ADMIN_USER / E2E_ADMIN_PASS (shell or .env.local). Secret values are never printed.
// The temp room and temp player are deleted afterwards. The admin_audit row stays (the audit log is never edited).

const ADMIN_USER = process.env['E2E_ADMIN_USER'] ?? '';
const ADMIN_PASS = process.env['E2E_ADMIN_PASS'] ?? '';
const HAVE_ADMIN = Boolean(ADMIN_USER && ADMIN_PASS);
const NAME = `e2e_test_${Date.now()}`;
const EMAIL = `${NAME}@example.com`;
const PASSWORD = randomBytes(18).toString('base64url');
const REASON = 'e2e force close check';

let userId = '';
let roomId = '';
let roomCode = '';
let coinsBefore = 0;
let ledgerBefore = 0;
let context: BrowserContext | undefined;
let page: Page;

function scrub(text: string): string {
  let t = text.split('Call log')[0] ?? text;
  for (const s of [ADMIN_PASS, PASSWORD, process.env['SUPABASE_SERVICE_ROLE_KEY'] ?? '']) if (s) t = t.split(s).join('***');
  return t;
}
async function signInAdmin() {
  try {
    await page.goto('/auth?admin=true');
    // Wait for React to attach, otherwise the browser would submit the form natively (credentials in the URL).
    await page.waitForFunction(() => {
      const form = document.querySelector('form');
      return !!form && Object.keys(form).some((k) => k.startsWith('__reactProps$'));
    });
    await page.getByLabel('Username').fill(ADMIN_USER);
    await page.getByLabel('Password').fill(ADMIN_PASS);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/admin');
  } catch (e) {
    throw new Error(`admin sign-in: ${scrub(e instanceof Error ? e.message : String(e))}`);
  }
}
const tableRow = () => page.locator('div.border-t').filter({ has: page.getByText(roomCode, { exact: true }) });

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  const created = await supabaseAdmin.auth.admin.createUser({ email: EMAIL, password: PASSWORD, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: NAME } });
  if (created.error || !created.data.user) throw new Error(`could not create the temp player: ${created.error?.message ?? 'unknown'}`);
  userId = created.data.user.id;
  // Unusual settings (Best of Three, 6 seats, 50,000 coins, a valid table level, 60 s) so no real player is ever matched into this test room.
  const room = await supabaseAdmin
    .from('rooms')
    .insert({ host_id: userId, kind: 'online', mode: 300, capacity: 6, status: 'waiting', match_coins: 50000, turn_seconds: 60, created_at: new Date(Date.now() - 120_000).toISOString() })
    .select('id,code')
    .single();
  if (room.error) throw new Error(`could not create the temp room: ${room.error.message}`);
  roomId = room.data.id;
  roomCode = room.data.code;
  const seat = await supabaseAdmin.from('room_players').insert({ room_id: roomId, user_id: userId, seat: 0, display_name: NAME });
  if (seat.error) throw new Error(`could not seat the temp player: ${seat.error.message}`);
  coinsBefore = (await supabaseAdmin.from('wallets').select('coins').eq('user_id', userId).single()).data?.coins ?? 0;
  ledgerBefore = (await supabaseAdmin.from('coin_ledger').select('id', { count: 'exact', head: true }).eq('user_id', userId)).count ?? 0;
  context = await browser.newContext();
  page = await context.newPage();
});

test.afterAll(async () => {
  const notes: string[] = [];
  await context?.close();
  if (userId) {
    try {
      const prof = await supabaseAdmin.from('profiles').select('display_name').eq('id', userId).single();
      if (prof.error || !prof.data.display_name.startsWith('e2e_test_')) throw new Error('refusing to delete: not an e2e_test_ player');
      // Order matters: session history points at the room, the room cascades to its seats and game state, then the rest, then the user.
      await supabaseAdmin.from('player_session_history').delete().eq('user_id', userId);
      const rooms = await supabaseAdmin.from('rooms').delete().eq('host_id', userId);
      if (rooms.error) throw new Error(`room: ${rooms.error.message}`);
      const roomLeft = await supabaseAdmin.from('rooms').select('id', { count: 'exact', head: true }).eq('id', roomId);
      notes.push(`temp room ${roomLeft.count === 0 ? 'deleted' : 'STILL EXISTS'}`);
      for (const table of ['player_restrictions', 'player_session_limits', 'player_aliases']) {
        await supabaseAdmin.from(table as 'player_restrictions').delete().eq('user_id', userId);
      }
      const del = await supabaseAdmin.auth.admin.deleteUser(userId);
      if (del.error) throw new Error(del.error.message);
      const left = await supabaseAdmin.from('profiles').select('id', { count: 'exact', head: true }).eq('id', userId);
      notes.push(`temp player ${left.count === 0 ? 'deleted' : 'STILL EXISTS'}`);
    } catch (e) {
      notes.push(`temp player NOT deleted (${e instanceof Error ? e.message : 'error'})`);
    }
  }
  console.log(`[cleanup] ${notes.join('; ')}`);
});

test('force close: needs a reason, closes only the room, writes audit, moves no coins', async () => {
  test.skip(!HAVE_ADMIN, 'E2E_ADMIN_USER / E2E_ADMIN_PASS missing');
  await signInAdmin();
  await page.goto('/admin/legacy');
  await expect(tableRow()).toHaveCount(1);

  // A reason shorter than 5 characters is blocked in the browser; the table stays open.
  const dialogs: string[] = [];
  const dismiss = async (d: import('@playwright/test').Dialog) => {
    dialogs.push(d.message());
    await d.dismiss();
  };
  page.on('dialog', dismiss);
  const reasonBox = tableRow().getByLabel(`Reason for closing table ${roomCode}`);
  await reasonBox.fill('abc');
  await tableRow().getByRole('button', { name: 'Force close' }).click();
  await page.waitForTimeout(1000);
  page.off('dialog', dismiss);
  expect(await reasonBox.evaluate((el) => (el as HTMLInputElement).validity.tooShort)).toBe(true);
  expect(dialogs).toHaveLength(0);
  expect((await supabaseAdmin.from('rooms').select('status').eq('id', roomId).single()).data?.status).toBe('waiting');

  // A proper reason: the confirm dialog names the table, accepting it closes the room.
  let confirmText = '';
  page.once('dialog', async (d) => {
    confirmText = d.message();
    await d.accept();
  });
  await reasonBox.fill(REASON);
  await tableRow().getByRole('button', { name: 'Force close' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved and audited.');
  expect(confirmText).toContain(roomCode);
  await expect(tableRow()).toHaveCount(0);

  // Database: status is the existing 'finished' value, audit row written, no coin movement.
  const room = await supabaseAdmin.from('rooms').select('status').eq('id', roomId).single();
  expect(room.data?.status).toBe('finished');
  const audit = await supabaseAdmin.from('admin_audit').select('action,details').eq('action', 'social_close_table').eq('details->>room_id', roomId);
  expect(audit.data).toHaveLength(1);
  expect((audit.data?.[0]?.details as Record<string, unknown>)['reason']).toBe(REASON);
  expect((audit.data?.[0]?.details as Record<string, unknown>)['previous_status']).toBe('waiting');
  expect((await supabaseAdmin.from('wallets').select('coins').eq('user_id', userId).single()).data?.coins).toBe(coinsBefore);
  expect((await supabaseAdmin.from('coin_ledger').select('id', { count: 'exact', head: true }).eq('user_id', userId)).count).toBe(ledgerBefore);
});

test('audit tab shows the close with admin, table and reason, and the action filter works', async () => {
  test.skip(!HAVE_ADMIN, 'E2E_ADMIN_USER / E2E_ADMIN_PASS missing');
  await page.goto('/admin/legacy');
  await page.getByRole('tab', { name: 'Audit logs' }).click();
  await page.getByLabel('Filter audit by action').selectOption('social_close_table');
  // Audit rows are kept forever, so earlier runs leave entries with the same reason: match this run's unique table code.
  const entry = page.locator('div.border-t').filter({ hasText: `Table ${roomCode}` });
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText('social close table');
  await expect(entry).toContainText(REASON);
  await expect(entry).toContainText('By ');
  // Filtered view only holds close-table entries.
  await expect(page.locator('div.border-t').filter({ hasText: /wallet adjustment|social countdown|social suspend/ })).toHaveCount(0);
});

test('a closed table is not reopened when its player opens it (matchmaking would otherwise start a game)', async () => {
  // The temp room is an old online room with one seated player, so opening it would normally start a match with computer players
  // and set the status back to "playing". After the force close it must stay finished and must not get a game.
  // Normally the admin test above has force-closed the room. Without admin credentials that test is skipped, so close the room
  // directly in the database instead: the guard only looks at the status, not at how the room got finished.
  const status = (await supabaseAdmin.from('rooms').select('status').eq('id', roomId).single()).data?.status;
  if (status !== 'finished') await supabaseAdmin.from('rooms').update({ status: 'finished' }).eq('id', roomId);
  const playerCtx = await (page.context().browser() as import('@playwright/test').Browser).newContext();
  try {
    const p = await playerCtx.newPage();
    await p.goto('/auth');
    await p.waitForFunction(() => {
      const form = document.querySelector('form');
      return !!form && Object.keys(form).some((k) => k.startsWith('__reactProps$'));
    });
    await p.getByLabel('Email').fill(EMAIL);
    await p.getByLabel('Password').fill(PASSWORD);
    await p.getByRole('button', { name: 'Sign in' }).click();
    await p.waitForURL((url) => !url.pathname.startsWith('/auth'));
    await p.goto(`/room/${roomId}`);
    await p.waitForTimeout(6000); // the room page polls the server a few times
  } finally {
    await playerCtx.close();
  }
  expect((await supabaseAdmin.from('rooms').select('status').eq('id', roomId).single()).data?.status).toBe('finished');
  expect((await supabaseAdmin.from('game_state').select('room_id', { count: 'exact', head: true }).eq('room_id', roomId)).count).toBe(0);
});
