import './env';
import { test, expect } from '@playwright/test';

// ONE sign-in / create-account page for every game: identical fields whichever game the player came from.
for (const next of ['/teenpatti', '/aviator', '/roulette', '/rummy']) {
  test(`same sign-in page for ${next}`, async ({ page }) => {
    await page.goto(`/auth?next=${encodeURIComponent(next)}`);
    await expect(page.getByTestId('platform-auth')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(page.getByLabel('Password')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
    await page.getByRole('button', { name: 'Create account' }).first().click();
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await expect(page.getByLabel('Display name')).toBeVisible();
    await expect(page.getByLabel('I confirm that I am 18 or older.')).toBeVisible();
    // game-specific fields never appear on sign-up
    await expect(page.getByLabel('Currency')).toHaveCount(0);
    await expect(page.getByLabel('Username')).toHaveCount(0);
  });
}

test('hub Register opens the create-account form, Login opens sign-in', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto('/');
  await page.getByRole('link', { name: 'Register' }).first().click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.goto('/');
  await page.getByRole('link', { name: 'Login' }).first().click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});
