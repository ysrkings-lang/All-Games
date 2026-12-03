import './env';
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Admin panel check (Players search, grant coins, suspend, countdown, audit, access control).
// Needs E2E_ADMIN_USER / E2E_ADMIN_PASS (admin username + password) in the shell or .env.local.
// Creates ONE temporary player in the real database and deletes it afterwards. Values of secrets are never printed.

const ADMIN_USER = process.env['E2E_ADMIN_USER'] ?? '';
const ADMIN_PASS = process.env['E2E_ADMIN_PASS'] ?? '';
const HAVE_ADMIN = Boolean(ADMIN_USER && ADMIN_PASS);
const NAME = `e2e_test_${Date.now()}`;
const EMAIL = `${NAME}@example.com`;
const PASSWORD = randomBytes(18).toString('base64url');

let userId = '';
let originalCountdown: number | null = null;
let adminContext: BrowserContext | undefined;
let tempContext: BrowserContext | undefined;
let adminPage: Page;
let tempPage: Page;
let cleanupReport = 'cleanup not run';
let tempSignedIn = false;

// Remove anything secret from an error message before it can reach the report.
function scrub(text: string): string {
  let t = text.split('Call log')[0] ?? text;
  for (const s of [ADMIN_PASS, PASSWORD, process.env['SUPABASE_SERVICE_ROLE_KEY'] ?? '']) if (s) t = t.split(s).join('***');
  return t;
}
async function guarded<T>(label: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw new Error(`${label}: ${scrub(e instanceof Error ? e.message : String(e))}`);
  }
}

// The dev server compiles pages on first visit. Clicking "Sign in" before React has attached would make the browser
// submit the form natively (credentials in the URL), so wait until the form is hydrated first.
async function waitForHydration(page: Page) {
  await page.waitForFunction(() => {
    const form = document.querySelector('form');
    return !!form && Object.keys(form).some((k) => k.startsWith('__reactProps$'));
  });
}

async function signInAdmin(page: Page) {
  await guarded('admin sign-in', async () => {
    await page.goto('/auth?admin=true');
    await waitForHydration(page);
    await page.getByLabel('Username').fill(ADMIN_USER);
    await page.getByLabel('Password').fill(ADMIN_PASS);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/admin');
  });
}
async function signInPlayer(page: Page) {
  await guarded('player sign-in', async () => {
    await page.goto('/auth');
    await waitForHydration(page);
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/auth'));
    tempSignedIn = true;
  });
}
// Fresh page load each time, so the "Saved and audited." message of an earlier test can never satisfy a later check.
async function openAdminTab(tab: string) {
  await adminPage.goto('/admin/legacy');
  await adminPage.getByRole('tab', { name: tab }).click();
}
const playerCard = () => adminPage.locator('p.font-bold').filter({ hasText: 'virtual coins' });
async function shownCoins(): Promise<number> {
  const text = await playerCard().first().innerText();
  const m = text.match(/([\d,]+) virtual coins/);
  if (!m?.[1]) throw new Error('could not read the coin balance from the player card');
  return Number(m[1].replace(/,/g, ''));
}
async function dbCoins(): Promise<number> {
  const r = await supabaseAdmin.from('wallets').select('coins').eq('user_id', userId).single();
  if (r.error) throw new Error(r.error.message);
  return r.data.coins;
}
async function searchPlayers(term: string) {
  const box = adminPage.getByLabel('Search player ID');
  await box.fill(term);
  await expect(playerCard()).toHaveCount(1);
  await expect(playerCard()).toContainText(NAME);
}
async function setCountdown(seconds: number) {
  const input = adminPage.locator('#countdown');
  await input.fill(String(seconds));
  await adminPage.getByRole('button', { name: 'Save countdown' }).click();
  await expect(adminPage.getByRole('status')).toHaveText('Saved and audited.');
}
async function dbCountdown(): Promise<number> {
  const r = await supabaseAdmin.from('app_settings').select('result_seconds').eq('id', 1).single();
  if (r.error) throw new Error(r.error.message);
  return r.data.result_seconds as number;
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  originalCountdown = await dbCountdown();
  const created = await supabaseAdmin.auth.admin.createUser({
    email: EMAIL,
    password: PASSWORD,
    email_confirm: true, app_metadata: { test_user: true },
    user_metadata: { display_name: NAME },
  });
  if (created.error || !created.data.user) throw new Error(`could not create the temp player: ${created.error?.message ?? 'unknown'}`);
  userId = created.data.user.id;
  adminContext = await browser.newContext();
  tempContext = await browser.newContext();
  adminPage = await adminContext.newPage();
  tempPage = await tempContext.newPage();
});

test.afterAll(async () => {
  const notes: string[] = [];
  await adminContext?.close();
  await tempContext?.close();
  // Countdown back to its original value.
  try {
    if (originalCountdown !== null && (await dbCountdown()) !== originalCountdown) {
      const r = await supabaseAdmin.from('app_settings').update({ result_seconds: originalCountdown }).eq('id', 1);
      if (r.error) throw new Error(r.error.message);
    }
    notes.push(`countdown ${originalCountdown !== null && (await dbCountdown()) === originalCountdown ? `restored to ${originalCountdown}` : 'NOT restored'}`);
  } catch (e) {
    notes.push(`countdown NOT restored (${e instanceof Error ? e.message : 'error'})`);
  }
  // Temp player: only ever delete a profile that is clearly ours.
  if (userId) {
    try {
      const prof = await supabaseAdmin.from('profiles').select('display_name').eq('id', userId).single();
      if (prof.error || !prof.data.display_name.startsWith('e2e_test_')) throw new Error('refusing to delete: not an e2e_test_ player');
      // Tables that would block the delete (NO ACTION), by user, then rooms the temp player hosted.
      for (const table of ['player_restrictions', 'player_session_history', 'player_session_limits', 'player_aliases', 'payment_requests', 'ad_claims', 'deal_score_history', 'game_result_statements', 'tournament_entries', 'player_reports']) {
        await supabaseAdmin.from(table as 'player_restrictions').delete().eq('user_id', userId);
      }
      await supabaseAdmin.from('referrals').delete().eq('referrer_id', userId);
      await supabaseAdmin.from('rooms').delete().eq('host_id', userId);
      const del = await supabaseAdmin.auth.admin.deleteUser(userId);
      if (del.error) throw new Error(del.error.message);
      const left = await supabaseAdmin.from('profiles').select('id', { count: 'exact', head: true }).eq('id', userId);
      notes.push(`temp player ${left.count === 0 ? 'deleted' : 'STILL EXISTS'}`);
    } catch (e) {
      notes.push(`temp player NOT deleted (${e instanceof Error ? e.message : 'error'})`);
    }
  } else {
    notes.push('temp player was never created');
  }
  cleanupReport = notes.join('; ');
  console.log(`[cleanup] ${cleanupReport}`);
});

test('a. admin logs in and opens /admin', async () => {
  test.skip(!HAVE_ADMIN, 'E2E_ADMIN_USER / E2E_ADMIN_PASS missing');
  await signInAdmin(adminPage);
  await adminPage.goto('/admin/legacy');
  await expect(adminPage.getByText('Admin management').first()).toBeVisible();
  await expect(adminPage.getByRole('tab', { name: 'Players' })).toBeVisible();
});

test('b. players tab: search by name and by full id returns 1 result', async () => {
  test.skip(!HAVE_ADMIN, 'E2E_ADMIN_USER / E2E_ADMIN_PASS missing');
  await openAdminTab('Players');
  await searchPlayers(NAME);
  await searchPlayers(userId);
});

test('b2. player card shows email, sign-in method, last login, games and wins', async () => {
  test.skip(!HAVE_ADMIN, 'E2E_ADMIN_USER / E2E_ADMIN_PASS missing');
  await openAdminTab('Players');
  await searchPlayers(userId);
  const line = adminPage.getByTestId('player-login');
  await expect(line).toHaveCount(1);
  await expect(line).toContainText(EMAIL);
  await expect(line).toContainText('Email + password');
  await expect(line).toContainText('last login never');
  await expect(line).toContainText('Games 0');
  await expect(line).toContainText('Won 0');
});

test('c. grant 10 coins with confirm dialog adds 10 to the balance', async () => {
  test.skip(!HAVE_ADMIN, 'E2E_ADMIN_USER / E2E_ADMIN_PASS missing');
  await openAdminTab('Players');
  await searchPlayers(userId);
  const before = await shownCoins();
  expect(before).toBe(await dbCoins());
  let dialogText = '';
  adminPage.once('dialog', async (d) => {
    dialogText = d.message();
    await d.accept();
  });
  await adminPage.getByLabel(`Promotional coins for ${userId}`).fill('10');
  await adminPage.getByLabel(`Promotion reason for ${userId}`).fill('e2e stage2');
  await adminPage.getByRole('button', { name: /Grant free coins/ }).click();
  await expect(adminPage.getByRole('status')).toHaveText('Saved and audited.');
  expect(dialogText).toContain(NAME);
  expect(dialogText).toContain('10');
  await expect(playerCard()).toContainText(`${before + 10} virtual coins`);
  expect(await dbCoins()).toBe(before + 10);
});

test('d. amount 200000 is blocked and the balance is unchanged', async () => {
  test.skip(!HAVE_ADMIN, 'E2E_ADMIN_USER / E2E_ADMIN_PASS missing');
  await openAdminTab('Players');
  await searchPlayers(userId);
  const before = await dbCoins();
  const dialogs: string[] = [];
  const onDialog = async (d: import('@playwright/test').Dialog) => {
    dialogs.push(d.message());
    await d.dismiss();
  };
  adminPage.on('dialog', onDialog);
  const amount = adminPage.getByLabel(`Promotional coins for ${userId}`);
  await amount.fill('200000');
  await adminPage.getByLabel(`Promotion reason for ${userId}`).fill('e2e stage2 too large');
  await adminPage.getByRole('button', { name: /Grant free coins/ }).click();
  await adminPage.waitForTimeout(1500);
  adminPage.off('dialog', onDialog);
  expect(await amount.evaluate((el) => (el as HTMLInputElement).validity.rangeOverflow)).toBe(true);
  expect(dialogs).toHaveLength(0);
  expect(await dbCoins()).toBe(before);
  await expect(playerCard()).toContainText(`${before} virtual coins`);
});

test('e. suspend blocks the temp player from playing, restore re-enables', async () => {
  test.skip(!HAVE_ADMIN, 'E2E_ADMIN_USER / E2E_ADMIN_PASS missing');
  await openAdminTab('Players');
  await searchPlayers(userId);
  await adminPage.getByLabel(`Restriction reason for ${userId}`).fill('e2e stage2 suspend');
  await adminPage.getByRole('button', { name: 'Suspend account' }).click();
  await expect(adminPage.getByRole('status')).toHaveText('Saved and audited.');
  await expect(playerCard()).toContainText('Suspended');
  // The temp player can sign in (suspension is enforced when joining tables), but cannot start a private friends room.
  await signInPlayer(tempPage);
  await tempPage.goto('/friends');
  await tempPage.getByRole('button', { name: /Create room/ }).click();
  await expect(tempPage.getByText(/suspended/i).first()).toBeVisible();
  const hosted = await supabaseAdmin.from('rooms').select('id', { count: 'exact', head: true }).eq('host_id', userId);
  expect(hosted.count).toBe(0);
  // Restore.
  await openAdminTab('Players');
  await searchPlayers(userId);
  await adminPage.getByLabel(`Restriction reason for ${userId}`).fill('e2e stage2 restore');
  await adminPage.getByRole('button', { name: 'Restore account' }).click();
  await expect(adminPage.getByRole('status')).toHaveText('Saved and audited.');
  await expect(playerCard()).not.toContainText('Suspended');
  const row = await supabaseAdmin.from('player_restrictions').select('suspended').eq('user_id', userId).single();
  expect(row.data?.suspended).toBe(false);
});

test('e2. logins tab lists the temp player sign-in; a past date range finds nothing', async () => {
  test.skip(!HAVE_ADMIN, 'E2E_ADMIN_USER / E2E_ADMIN_PASS missing');
  await openAdminTab('Logins');
  await adminPage.getByLabel('Search login history by player').fill(NAME);
  const rows = adminPage.getByTestId('login-row');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(NAME);
  await expect(rows.first()).toContainText(EMAIL);
  await expect(rows.first()).toContainText('Email + password');
  await adminPage.getByLabel('Logins to date').fill('2020-01-01');
  await expect(adminPage.getByText('No sign-ins found.')).toBeVisible();
});

test('f. countdown to 10 saves, then is set back to the original', async () => {
  test.skip(!HAVE_ADMIN, 'E2E_ADMIN_USER / E2E_ADMIN_PASS missing');
  await openAdminTab('Settings');
  const original = Number(await adminPage.locator('#countdown').inputValue());
  expect(original).toBe(originalCountdown);
  await setCountdown(10);
  expect(await dbCountdown()).toBe(10);
  await openAdminTab('Settings');
  await setCountdown(original);
  expect(await dbCountdown()).toBe(original);
});

test('g. audit tab lists coins, suspend and countdown entries', async () => {
  test.skip(!HAVE_ADMIN, 'E2E_ADMIN_USER / E2E_ADMIN_PASS missing');
  await openAdminTab('Audit logs');
  // Look at the audit rows only: the action filter dropdown above them also contains these words in hidden <option>s.
  const rows = adminPage.locator('div.border-t');
  await expect(rows.filter({ hasText: /wallet adjustment/i }).first()).toBeVisible();
  await expect(rows.filter({ hasText: /social suspend/i }).first()).toBeVisible();
  await expect(rows.filter({ hasText: /social countdown/i }).first()).toBeVisible();
});

test('h. the temp player opening /admin gets "Admin access required"', async () => {
  // Needs no admin credentials: signs in as the temp player (a fresh session if e did not run).
  if (!tempSignedIn) await signInPlayer(tempPage);
  await tempPage.goto('/admin');
  await expect(tempPage.getByTestId('admin-403')).toBeVisible({ timeout: 45_000 });
  await expect(tempPage.getByText('Admin management')).toHaveCount(0);
});
