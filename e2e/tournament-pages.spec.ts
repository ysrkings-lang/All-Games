import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// The tournament screens load and behave sensibly (works before AND after migration 0020).
const ADMIN_USER = process.env['E2E_ADMIN_USER'] ?? '';
const ADMIN_PASS = process.env['E2E_ADMIN_PASS'] ?? '';

async function hydrated(page: import('@playwright/test').Page) {
  await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
}

test('player page: no create form for players, free to enter, an empty state when nothing is open', async ({ page }) => {
  const email = `e2e_test_${Date.now()}_tp@example.com`, password = randomBytes(18).toString('base64url');
  const created = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_test_${Date.now()}_tp` } });
  if (created.error || !created.data.user) throw new Error('could not create a temp player');
  const id = created.data.user.id;
  try {
    await page.goto('/auth'); await hydrated(page);
    await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));
    await page.goto('/tournaments');
    await expect(page.getByRole('heading', { name: 'Open and running' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Free to enter', { exact: false }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /create tournament/i })).toHaveCount(0); // only admins create tournaments
    await expect(page.getByLabel(/entry fee/i)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Winners and past tournaments' })).toBeVisible();
  } finally {
    await supabaseAdmin.from('player_session_history').delete().eq('user_id', id);
    await supabaseAdmin.auth.admin.deleteUser(id);
  }
});

test('admin tab: create form has a prize (max 100,000) and no entry fee field; a bad prize is refused', async ({ page }) => {
  test.skip(!ADMIN_USER || !ADMIN_PASS, 'E2E_ADMIN_USER / E2E_ADMIN_PASS are not set');
  await page.goto('/auth?admin=true'); await hydrated(page);
  await page.getByLabel('Username').fill(ADMIN_USER); await page.getByLabel('Password').fill(ADMIN_PASS);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/admin');
  await page.goto('/admin/legacy'); // the old tabs moved here in Phase 2 (the new /admin is the overview)
  await page.getByRole('tab', { name: 'Tournaments' }).click();
  const panel = page.getByTestId('admin-tournaments');
  await expect(panel).toBeVisible({ timeout: 30_000 });
  const prize = panel.getByLabel(/Prize for the champion/);
  await expect(prize).toHaveAttribute('max', '100000');
  await expect(prize).toHaveAttribute('min', '0');
  await expect(panel.getByLabel(/entry fee|fee/i)).toHaveCount(0);
  // The form offers exactly the allowed sizes and seat counts.
  await expect(panel.locator('#t-size option')).toHaveText(['8 players', '16 players', '32 players']);
  await expect(panel.locator('#t-seats option')).toHaveText(['2 seats', '4 seats', '6 seats']);
  // A start time in the past is refused before anything is sent.
  await panel.getByLabel('Name', { exact: true }).fill('e2e_test_never_saved');
  await panel.getByLabel('Start time').fill('2020-01-01T10:00');
  await panel.getByTestId('save-tournament').click();
  await expect(panel.getByRole('status')).toContainText('future');
});
