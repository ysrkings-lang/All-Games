import './env';
import { test, expect } from '@playwright/test';

// Public checks, no credentials needed: the lobby has no admin link, and /admin-login opens the admin sign-in.
test('the Rummy lobby does not link to the admin sign-in', async ({ page }) => {
  await page.goto('/rummy');
  await expect(page.getByText('RUMMY ONLINE').first()).toBeVisible();
  // Let the page finish loading first, so the check cannot pass just because it ran too early.
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('link', { name: /admin/i })).toHaveCount(0);
  // The normal "Sign in" link carries admin=false; only links to the admin sign-in (admin=true) or to /admin pages count.
  await expect(page.locator('a[href*="admin=true"], a[href^="/admin"]')).toHaveCount(0);
});

test('/admin-login opens the admin sign-in form (username, not email)', async ({ page }) => {
  await page.goto('/admin-login');
  await expect(page).toHaveURL(/\/auth\?.*admin=true/);
  await expect(page.getByLabel('Username')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  // The admin form has no Google / sign-up options.
  await expect(page.getByRole('button', { name: /Continue with Google/ })).toHaveCount(0);
});
