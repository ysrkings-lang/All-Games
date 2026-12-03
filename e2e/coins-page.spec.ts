import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';
import { DEPOSITS_ENABLED, WITHDRAWALS_ENABLED } from '../src/game/social-policy';

// Follows the two switches in social-policy.ts. Buying OFF: /coins says "Coming soon", /deposit is switched off. Buying ON: /coins opens the payment screen.
// Withdrawals OFF: no Withdraw link anywhere. ON: the hub shows the link and /withdraw opens.
test('the Coins page says Coming soon; no payment form; no Withdraw link', async ({ page }) => {
  test.setTimeout(120_000);
  const email = `e2e_test_${Date.now()}_coins@example.com`; const password = randomBytes(18).toString('base64url');
  const created = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: 'e2e_coins' } });
  if (created.error || !created.data.user) throw new Error('could not create the temp player');
  try {
    await page.goto('/auth');
    await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
    await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));
    await page.setViewportSize({ width: 1500, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Deposit' }).first()).toBeVisible({ timeout: 30_000 });
    if (WITHDRAWALS_ENABLED) await expect(page.getByRole('link', { name: /Withdraw/ }).first()).toBeVisible();
    else { await expect(page.getByRole('link', { name: /Withdraw/ })).toHaveCount(0); await expect(page.locator('body')).not.toContainText('Withdraw to your bank'); }
    await page.getByRole('link', { name: 'Deposit' }).first().click();
    if (DEPOSITS_ENABLED) {
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 30_000 }).toBe('/deposit');
      await expect(page.getByTestId('switched-off')).toHaveCount(0);
    } else {
      await expect(page.getByTestId('coins-coming-soon')).toContainText('Coming soon', { timeout: 30_000 });
      await page.goto('/deposit');
      await expect(page.getByTestId('switched-off')).toBeVisible({ timeout: 30_000 });
    }
    await page.goto('/withdraw');
    if (WITHDRAWALS_ENABLED) await expect(page.getByTestId('switched-off')).toHaveCount(0);
    else await expect(page.getByTestId('switched-off')).toBeVisible({ timeout: 30_000 });
  } finally { await supabaseAdmin.auth.admin.deleteUser(created.data.user.id); }
});
