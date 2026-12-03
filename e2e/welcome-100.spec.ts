import './env';
import { test, expect, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { WELCOME_CREDIT } from '../src/game/coin-policy';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// NEEDS MIGRATION 0014 (not applied yet). Skipped until you set E2E_MIGRATION_0014=applied after applying it.
//   new account -> wallet shows 100 -> join a 100-coin table -> make a move -> balance is still 100 -> account deleted.
// It uses an unusual table (Best of Three, 6 seats, 60 s) so no real player can be matched into it.
const NEEDS_MIGRATION = process.env['E2E_MIGRATION_0014'] !== 'applied';

async function waitForHydration(page: Page) {
  await page.waitForFunction(() => {
    const form = document.querySelector('form');
    return !!form && Object.keys(form).some((k) => k.startsWith('__reactProps$'));
  });
}

test.use({ viewport: { width: 1280, height: 720 } });

test('new account: the welcome coins (one wallet), plays a 100 table, balance stays the same', async ({ page }) => {
  test.skip(NEEDS_MIGRATION, 'needs migration 0014 (rooms rule must allow 100; not applied yet)');
  test.setTimeout(150_000);
  const NAME = `e2e_test_${Date.now()}`;
  const EMAIL = `${NAME}@example.com`;
  const PASSWORD = randomBytes(18).toString('base64url');
  const created = await supabaseAdmin.auth.admin.createUser({ email: EMAIL, password: PASSWORD, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: NAME } });
  if (created.error || !created.data.user) throw new Error('could not create the temp player');
  const id = created.data.user.id;
  try {
    // Wallet and history: exactly one welcome credit of 100.
    expect((await supabaseAdmin.from('wallets').select('coins').eq('user_id', id).single()).data?.coins).toBe(WELCOME_CREDIT);
    const ledger = await supabaseAdmin.from('coin_ledger').select('amount,reason').eq('user_id', id);
    expect(ledger.data).toEqual([{ amount: WELCOME_CREDIT, reason: 'welcome credit' }]);

    await page.goto('/auth');
    await waitForHydration(page);
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));
    await page.goto('/rummy');
    await expect(page.locator('body')).toContainText(new RegExp(`YOUR COINS\\s*${WELCOME_CREDIT.toLocaleString('en-IN')}(?!\\d)`));

    // Join the 100 table (Best of Three, Normal 60 s, 6 players).
    await page.getByTestId('play-deals').click(); // Deals Rummy card opens the table list
    await page.getByRole('tab', { name: /Normal/ }).click();
    await page.getByTestId('level-100').click();
    await expect(page.getByTestId('level-100')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('tr').filter({ hasText: /Best of Three/ }).filter({ hasText: /6\s*players/i }).getByRole('button', { name: /Play online/ }).click();
    await page.waitForURL('**/room/**');
    await expect(page.getByText('WILD JOKER')).toBeVisible({ timeout: 90_000 }); // 20 s matchmaking wait, then the deal
    await expect(page.getByText('Shuffling the deck')).toHaveCount(0, { timeout: 40_000 });

    // Make one move (draw from the closed deck) when it is our turn.
    if (await page.getByText('Pick a card').isVisible().catch(() => false)) {
      await page.getByText('CLOSED DECK').click();
      await expect(page.getByText(/Select a card to discard/)).toBeVisible();
    }

    // The room is a 100-coin table and nothing was charged.
    const room = await supabaseAdmin.from('rooms').select('match_coins').eq('host_id', id);
    expect(room.data?.map((r) => r.match_coins)).toEqual([100]);
    expect((await supabaseAdmin.from('wallets').select('coins').eq('user_id', id).single()).data?.coins).toBe(WELCOME_CREDIT);
    expect((await supabaseAdmin.from('coin_ledger').select('id', { count: 'exact', head: true }).eq('user_id', id)).count).toBe(1);
  } finally {
    await supabaseAdmin.from('player_session_history').delete().eq('user_id', id);
    await supabaseAdmin.from('rooms').delete().eq('host_id', id);
    await supabaseAdmin.from('player_aliases').delete().eq('user_id', id);
    await supabaseAdmin.auth.admin.deleteUser(id);
  }
});
