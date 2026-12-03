import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';
import { WELCOME_CREDIT } from '../src/game/coin-policy';

// Aviator inside the platform (needs migration 0025 and VITE_AVIATOR=on in .env.development.local). Free demo credits only.
//  sign in -> account page sets the player up (10,000 demo credits once) -> confirm 18+ -> place a bet -> cash out while the plane flies ->
//  the credits, bet and cash-out are recorded; computer bettors are labelled AI. The temporary player is deleted afterwards.
const loose = supabaseAdmin as any;
test('Aviator: demo credits once, bet, cash out, recorded; computers marked AI', async ({ page }) => {
  test.setTimeout(240_000);
  const probe = await loose.from('av_config').select('key').limit(1);
  test.skip(!!probe.error, 'needs migration 0025');
  const name = `e2e_test_${Date.now()}_av`;
  const email = `${name}@example.com`; const password = randomBytes(18).toString('base64url');
  const created = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: name } });
  if (created.error || !created.data.user) throw new Error('could not create the temp player');
  const id = created.data.user.id;
  try {
    await page.goto('/auth');
    await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
    await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));

    // account page: the balance is the ONE wallet (the welcome coins, once; no Aviator demo credit), then 18+ is confirmed
    await page.goto('/aviator/account');
    await expect(page.getByTestId('av-account')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('av-balance')).toContainText(WELCOME_CREDIT.toLocaleString('en-US'), { timeout: 30_000 });
    await page.reload();
    await expect(page.getByTestId('av-balance')).toContainText(WELCOME_CREDIT.toLocaleString('en-US'), { timeout: 30_000 });
    expect((await loose.from('av_transactions').select('amount').eq('user_id', id).eq('type', 'demo_credit')).data).toEqual([]);
    expect(Number((await loose.from('wallets').select('coins').eq('user_id', id).single()).data.coins)).toBe(WELCOME_CREDIT);
    await page.getByRole('button', { name: 'I am 18 or older' }).click();
    await expect(page.getByText('Confirmed.')).toBeVisible({ timeout: 20_000 });

    // the game: computers are labelled AI
    await page.goto('/aviator');
    await expect(page.getByTestId('bet-panel-1')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('(AI)').first()).toBeVisible({ timeout: 30_000 });

    // bet in the betting window, then cash out while the plane flies
    const panel = page.getByTestId('bet-panel-1');
    const action = panel.locator('button[class*="min-h-[72px]"]'); // the big Bet / Cash out button of the panel
    const betBtn = action.filter({ hasText: /^Bet/ });
    // The panel now starts with an auto cash-out at 1.50x switched on (disconnect protection). This test cashes out by hand, so check the default, then clear it.
    const autoBox = panel.getByRole('checkbox');
    await expect(autoBox).toBeChecked(); await expect(panel.getByLabel(/Auto cashout multiplier/)).toHaveValue('1.50');
    await autoBox.uncheck();
    await expect(betBtn).toBeEnabled({ timeout: 60_000 });
    await betBtn.click();
    await expect.poll(async () => (await loose.from('av_bets').select('amount,status').eq('user_id', id)).data?.length ?? 0, { timeout: 20_000 }).toBe(1);
    const cash = action.filter({ hasText: /Cash out/ });
    await expect(cash).toBeVisible({ timeout: 60_000 });
    await cash.click();
    await expect.poll(async () => (await loose.from('av_bets').select('status').eq('user_id', id)).data?.[0]?.status ?? '', { timeout: 30_000 }).toMatch(/cashed_out|lost/); // lost only if the plane crashed first
    const bet = (await loose.from('av_bets').select('amount,status,payout,cashout_multiplier').eq('user_id', id)).data[0];
    const tx = (await loose.from('av_transactions').select('type,amount').eq('user_id', id).order('created_at')).data as { type: string; amount: number }[];
    expect(tx.map((t) => t.type)).toContain('bet');
    if (bet.status === 'cashed_out') {
      expect(tx.map((t) => t.type)).toContain('win');
      expect(Number(bet.payout)).toBeGreaterThanOrEqual(Number(bet.amount));
      await expect.poll(async () => Number((await loose.from('wallets').select('coins').eq('user_id', id).single()).data.coins), { timeout: 20_000 }).toBe(WELCOME_CREDIT - Number(bet.amount) + Math.floor(Number(bet.payout)));
    }
    // fairness page loads
    await page.goto('/aviator/fairness');
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 20_000 });
  } finally {
    await supabaseAdmin.auth.admin.deleteUser(id);
  }
});
