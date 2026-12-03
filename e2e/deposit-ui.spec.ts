import './env';
import { test, expect, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';
import { DEPOSITS_ENABLED } from '../src/game/social-policy';
import { RECHARGE_AMOUNTS, coinsForRupees } from '../src/features/recharge-policy';

// Deposit page (no migration needed: it only checks the screen; nothing is submitted).
// Rule: the player pays whole rupees from 5 to 50,000 and gets 2 coins per rupee. Seventeen quick plans (5, 10, 20, 50, 100, 200, 300, 400, 500, 1000, 2000, 3000, 4000, 5000, 10000, 20000, 50000), plus a box to type any amount.

async function waitForHydration(page: Page) {
  await page.waitForFunction(() => {
    const form = document.querySelector('form');
    return !!form && Object.keys(form).some((k) => k.startsWith('__reactProps$'));
  });
}

test.skip(!DEPOSITS_ENABLED, 'buying coins is switched off (DEPOSITS_ENABLED = false); this screen test runs when it is switched on');
test('signed-in player: seventeen plan buttons and a typing box; coins are 2 per rupee; wrong amounts are refused; no manual form', async ({ page, isMobile }) => {
  const NAME = `e2e_test_${Date.now()}`;
  const EMAIL = `${NAME}@example.com`;
  const PASSWORD = randomBytes(18).toString('base64url');
  const created = await supabaseAdmin.auth.admin.createUser({ email: EMAIL, password: PASSWORD, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: NAME } });
  if (created.error || !created.data.user) throw new Error('could not create the temp player');
  const id = created.data.user.id;
  try {
    await page.goto('/auth');
    await waitForHydration(page);
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));

    // The lobby's Virtual Coins button goes to the Deposit page.
    await page.goto('/rummy');
    // On a phone the lobby has no such button (it sits in the desktop wallet card; phone players use the Wallet tab), so a phone opens the page directly.
    if (isMobile) await page.goto('/deposit'); else await page.getByRole('link', { name: 'Virtual Coins' }).first().click();
    await page.waitForURL('**/deposit');
    await expect(page.getByRole('heading', { name: /Choose an amount/ })).toBeVisible();

    // Exactly the seventeen plans, each with the right coins (2 per rupee). No form until an amount is chosen.
    await expect(page.locator('[data-testid^="amount-"]')).toHaveCount(17);
    for (const a of RECHARGE_AMOUNTS) {
      const b = page.getByTestId(`amount-${a}`);
      await expect(b).toContainText(`₹${a.toLocaleString('en-IN')}`);
      await expect(b).toContainText(`${coinsForRupees(a).toLocaleString('en-US')} coins`);
    }
    await expect(page.getByTestId('gateway-box')).toHaveCount(0);

    // A button: payment details appear with the exact price, coins and a UPI ID.
    await page.getByTestId('amount-50').click();
    await expect(page.getByTestId('amount-50')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('heading', { name: 'Pay ₹50 for 100 coins' })).toBeVisible();
    await expect(page.getByTestId('pay-online')).toContainText('Pay ₹50');
    await expect(page.getByTestId('upi-id')).toHaveCount(0); // no manual UPI/UTR form any more

    // Typing any amount: coins follow at once, and it replaces the button choice.
    const manual = page.getByTestId('manual-amount');
    await manual.fill('750');
    await expect(page.getByTestId('manual-hint')).toHaveText('You get 1,500 coins.');
    await expect(page.getByRole('heading', { name: 'Pay ₹750 for 1,500 coins' })).toBeVisible();
    await expect(page.getByTestId('amount-50')).toHaveAttribute('aria-checked', 'false');
    await manual.fill('1,500');
    await expect(page.getByRole('heading', { name: 'Pay ₹1,500 for 3,000 coins' })).toBeVisible();

    // The two ends are allowed...
    await manual.fill('5');
    await expect(page.getByRole('heading', { name: 'Pay ₹5 for 10 coins' })).toBeVisible();
    await manual.fill('50000');
    await expect(page.getByRole('heading', { name: 'Pay ₹50,000 for 100,000 coins' })).toBeVisible();
    // ...and one step outside is not: a clear message and no payment form.
    for (const bad of ['4', '50001', '1']) {
      await manual.fill(bad);
      await expect(page.getByTestId('manual-hint')).toHaveText('Enter a whole amount from ₹5 to ₹50,000.');
      await expect(page.getByTestId('gateway-box')).toHaveCount(0);
    }
    // Letters and dots are not accepted in the box.
    await manual.fill('12.5abc');
    await expect(manual).toHaveValue('125');
    // Clearing the box goes back to the chosen button.
    await manual.fill('');
    await expect(page.getByRole('heading', { name: 'Pay ₹50 for 100 coins' })).toBeVisible();

    // Nothing was created in the database by this test.
    const rows = await supabaseAdmin.from('payment_requests').select('id', { count: 'exact', head: true }).eq('user_id', id);
    expect(rows.count).toBe(0);

    // A normal player cannot open the admin approval page.
    await page.goto('/admin-payments');
    await expect(page.getByText('Admin access required').first()).toBeVisible({ timeout: 30_000 });
  } finally {
    await supabaseAdmin.from('player_session_history').delete().eq('user_id', id);
    await supabaseAdmin.from('player_aliases').delete().eq('user_id', id);
    await supabaseAdmin.auth.admin.deleteUser(id);
  }
});
