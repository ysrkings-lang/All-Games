import './env';
import { test, expect, type Browser, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Social, end to end with TWO temporary players (real database, deleted afterwards).
//  Without migration 0036 (not applied by the assistant) the pages must say "not open yet" and nothing may break.
//  With it: friend request -> accept -> online shows -> invite to a Rummy friends room -> both are in the same room;
//           club: create -> join -> chat -> the other member sees it.
const db = supabaseAdmin as any;
const stamp = Date.now(); const password = randomBytes(18).toString('base64url');
const U = { a: { id: '', email: `e2e_test_${stamp}_sa@example.com`, name: `e2e_sa_${stamp}`, cid: '' }, b: { id: '', email: `e2e_test_${stamp}_sb@example.com`, name: `e2e_sb_${stamp}`, cid: '' } };
let migrated = false; let roomId = '';

async function signIn(page: Page, email: string) {
  await page.goto('/auth');
  await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
  await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/auth'));
}
test.beforeAll(async () => {
  migrated = !(await db.from('friendships').select('id').limit(1)).error;
  for (const u of Object.values(U)) {
    const r = await supabaseAdmin.auth.admin.createUser({ email: u.email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: u.name } });
    if (r.error || !r.data.user) throw new Error('could not create a temp player'); u.id = r.data.user.id;
    await db.from('profiles').upsert({ id: u.id, display_name: u.name }, { onConflict: 'id', ignoreDuplicates: true });
    u.cid = (await db.from('profiles').select('customer_id').eq('id', u.id).single()).data?.customer_id ?? '';
  }
});
test.afterAll(async () => {
  const ids = Object.values(U).map((u) => u.id).filter(Boolean);
  if (migrated) {
    await db.from('clubs').delete().in('owner_id', ids);
    for (const id of ids) { await db.from('notifications').delete().eq('user_id', id); await db.from('game_invites').delete().or(`from_user.eq.${id},to_user.eq.${id}`); await db.from('private_messages').delete().or(`sender.eq.${id},recipient.eq.${id}`); await db.from('friendships').delete().or(`requester.eq.${id},addressee.eq.${id}`); await db.from('club_members').delete().eq('user_id', id); }
  }
  const rooms = (await db.from('rooms').select('id').in('host_id', ids)).data ?? [];
  for (const r of rooms) { await db.from('player_session_history').delete().eq('room_id', r.id); await db.from('room_messages').delete().eq('room_id', r.id); await db.from('room_players').delete().eq('room_id', r.id); await db.from('rooms').delete().eq('id', r.id); }
  for (const id of ids) await supabaseAdmin.auth.admin.deleteUser(id).catch(() => undefined);
});

test('without migration 0036 the social pages say "not open yet" and the lobby still works', async ({ page }) => {
  test.skip(migrated, 'migration 0036 is applied: the full flow runs instead');
  await signIn(page, U.a.email);
  await page.goto('/social'); await expect(page.getByTestId('social-needs-migration')).toBeVisible({ timeout: 45_000 });
  await page.goto('/clubs'); await expect(page.getByTestId('clubs-needs-migration')).toBeVisible({ timeout: 45_000 });
  await page.goto('/'); await expect(page.getByTestId('notif-bell')).toHaveCount(0);
  await page.goto('/friends'); await expect(page.getByTestId('create-room')).toBeVisible({ timeout: 45_000 }); // the old friends-room page is untouched
});

test('friends: request -> accept -> online -> invite -> both join the same room; then a club with chat', async ({ browser }: { browser: Browser }) => {
  test.skip(!migrated, 'needs migration 0036_social.sql (not applied yet)'); test.setTimeout(420_000);
  const ca = await browser.newContext(); const cb = await browser.newContext(); const a = await ca.newPage(); const b = await cb.newPage();
  try {
    await signIn(a, U.a.email); await signIn(b, U.b.email);
    // A finds B by customer ID and sends a request
    await a.goto('/social'); await a.getByRole('tab', { name: 'find' }).click();
    await a.getByLabel('Customer ID or name').fill(U.b.cid); await a.getByRole('button', { name: 'Search' }).click();
    await expect(a.getByTestId('search-results')).toContainText(U.b.name, { timeout: 30_000 });
    await expect(a.getByTestId('search-results')).not.toContainText('@'); // no e-mail anywhere
    await a.getByRole('button', { name: `Add ${U.b.name}` }).click(); await expect(a.getByTestId('search-results')).toContainText('Request sent');
    // B accepts
    await b.goto('/social'); await b.getByRole('tab', { name: /requests/i }).click();
    await expect(b.getByTestId('incoming-list')).toContainText(U.a.name, { timeout: 30_000 });
    await b.getByRole('button', { name: `Accept ${U.a.name}` }).click(); await expect(b.getByRole('status')).toContainText('friends');
    // A sees B online (B's page pings every 60 s and once at the start)
    await a.goto('/social'); await expect(a.getByTestId('friend-row').filter({ hasText: U.b.name }).getByTestId('friend-status')).toContainText(/Online|In game/, { timeout: 45_000 });
    // A opens a friends room and invites B
    await a.goto('/friends'); await a.getByTestId('create-room').click(); await a.waitForURL(/\/room\//, { timeout: 45_000 }); roomId = a.url().split('/room/')[1]!.split(/[?#]/)[0]!;
    await a.getByRole('button', { name: 'Invite a friend' }).click(); await a.getByRole('button', { name: `Invite ${U.b.name}` }).click();
    await expect(a.getByRole('status').filter({ hasText: 'Invitation sent' })).toBeVisible({ timeout: 20_000 });
    // B gets the notification (realtime, or the 30 s poll) and joins
    await b.goto('/'); await expect(b.getByTestId('notif-count')).toBeVisible({ timeout: 60_000 });
    await b.getByTestId('notif-bell').click(); await b.getByTestId('notif-panel').getByRole('button', { name: 'Join' }).first().click();
    await b.waitForURL(/\/room\//, { timeout: 45_000 }); expect(b.url()).toContain(roomId);
    await expect.poll(async () => ((await db.from('room_players').select('user_id').eq('room_id', roomId)).data ?? []).length, { timeout: 20_000 }).toBe(2);
    // club: A creates, B joins, chat both ways
    const club = `E2E club ${stamp}`;
    await a.goto('/clubs'); await a.getByLabel('Club name').fill(club); await a.getByRole('button', { name: 'Create club' }).click();
    await expect(a.getByTestId('club-name')).toHaveText(club, { timeout: 30_000 });
    await b.goto('/clubs'); await b.getByLabel('Search clubs').fill(club); await b.getByRole('button', { name: `Join ${club}` }).click();
    await expect(b.getByTestId('my-club')).toBeVisible({ timeout: 30_000 });
    await a.reload(); await expect(a.getByTestId('club-member')).toHaveCount(2, { timeout: 30_000 });
    await a.getByRole('textbox', { name: 'Club message' }).fill('hello club'); await a.getByRole('button', { name: 'Send club message' }).click();
    await b.getByTestId('my-club').click(); await expect(b.getByTestId('club-chat')).toContainText('hello club', { timeout: 30_000 });
    // a member has no Remove button for the owner
    await expect(b.getByRole('button', { name: /^Remove / })).toHaveCount(0);
  } finally { await ca.close(); await cb.close(); }
});
