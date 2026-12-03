import './env';
import { test, expect, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Lobby table levels. Runs today (no migration needed): it only looks at the lobby buttons.
// Levels must be exactly these seventeen, in this order (the same list as TABLE_LEVELS in src/game/coin-policy.ts).
const LEVELS = [5, 10, 20, 25, 50, 100, 300, 400, 500, 1000, 2000, 3000, 4000, 5000, 10000, 20000, 50000];
const label = (n: number) => n.toLocaleString('en-US');

async function waitForHydration(page: Page) {
  await page.waitForFunction(() => {
    const form = document.querySelector('form');
    return !!form && Object.keys(form).some((k) => k.startsWith('__reactProps$'));
  });
}

test('signed out: exactly seventeen level buttons, no free-text amount box, none disabled', async ({ page }) => {
  await page.goto('/rummy');
  await waitForHydration(page);
  await page.getByTestId('play-points').click(); // the table setup opens from the Points Rummy card
  await expect(page.getByTestId('level-100')).toBeVisible();
  const buttons = page.locator('[data-testid^="level-"]');
  await expect(buttons).toHaveCount(17);
  expect(await buttons.evaluateAll((els) => els.map((e) => e.textContent?.trim()))).toEqual(LEVELS.map(label));
  await expect(page.locator('#match-coins')).toHaveCount(0);
  await expect(page.locator('[data-testid^="level-"]:disabled')).toHaveCount(0);
  // Nothing to afford yet, so the preview level (10,000) is pre-selected.
  await expect(page.getByTestId('level-10000')).toHaveAttribute('aria-pressed', 'true');
});

test('a player with 30 coins can pick 5, 10, 20 and 25; everything from 50 up is disabled "Need N coins"', async ({ page }) => {
  const NAME = `e2e_test_${Date.now()}`;
  const EMAIL = `${NAME}@example.com`;
  const PASSWORD = randomBytes(18).toString('base64url');
  const created = await supabaseAdmin.auth.admin.createUser({ email: EMAIL, password: PASSWORD, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: NAME } });
  if (created.error || !created.data.user) throw new Error('could not create the temp player');
  const id = created.data.user.id;
  try {
    // Whatever the welcome credit is, this test needs exactly 30 coins.
    await supabaseAdmin.from('wallets').update({ coins: 30 }).eq('user_id', id);
    const wallet = await supabaseAdmin.from('wallets').select('coins').eq('user_id', id).single();
    expect(wallet.data?.coins).toBe(30);
    await page.goto('/auth');
    await waitForHydration(page);
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));
    await page.goto('/rummy');
    await expect(page.locator('body')).toContainText(/YOUR COINS\s*30(?!\d)/);
    await page.getByTestId('play-points').click();
    // 25 is enabled and selected by default (the highest level this balance covers); 5, 10 and 20 are enabled too.
    for (const n of [5, 10, 20, 25]) await expect(page.getByTestId(`level-${n}`)).toBeEnabled();
    await expect(page.getByTestId('level-25')).toHaveAttribute('aria-pressed', 'true');
    for (const n of LEVELS.filter((l) => l > 30)) {
      const b = page.getByTestId(`level-${n}`);
      await expect(b).toBeDisabled();
      await expect(b).toHaveText(`Need ${label(n)} coins`);
    }
    // Clicking a disabled level changes nothing.
    await page.getByTestId('level-100').click({ force: true });
    await expect(page.getByTestId('level-25')).toHaveAttribute('aria-pressed', 'true');
  } finally {
    await supabaseAdmin.from('player_session_history').delete().eq('user_id', id);
    await supabaseAdmin.from('player_aliases').delete().eq('user_id', id);
    await supabaseAdmin.auth.admin.deleteUser(id);
  }
});
