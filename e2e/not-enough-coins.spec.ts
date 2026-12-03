import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';
import { DAILY_REWARD_ENABLED, DEPOSITS_ENABLED, TOPUP_ENABLED } from '../src/game/social-policy';

// "Not enough coins" in every game, with the free top-up button (and the daily reward only while it is switched on) and NO "Deposit" button while buying is off; the server refuses too.
// One temporary player with 0 coins (needs migrations 0032/0033 and the three game flags on in .env.development.local). Deleted afterwards.
const loose = supabaseAdmin as any;
test('0 coins: every game says Not enough coins and offers the refills; the servers refuse', async ({ page }) => {
  test.setTimeout(240_000);
  const stamp = Date.now(); const email = `e2e_test_${stamp}_nec@example.com`; const password = randomBytes(18).toString('base64url');
  const created = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_nec_${stamp}`, age_confirmed: 'true' } });
  if (created.error || !created.data.user) throw new Error('could not create the temp player');
  const id = created.data.user.id;
  try {
    await expect.poll(async () => (await loose.from('wallets').select('coins').eq('user_id', id).maybeSingle()).data?.coins, { timeout: 20_000 }).toBeGreaterThanOrEqual(0);
    await loose.from('wallets').update({ coins: 0 }).eq('user_id', id);
    await page.goto('/auth');
    await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
    await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));
    // "Deposit" shows only while buying is switched on
    const noBuy = async () => expect(page.getByTestId('not-enough-coins').first().getByRole('link', { name: 'Deposit' })).toHaveCount(DEPOSITS_ENABLED ? 1 : 0);

    // Rummy: the table list for the default level
    await page.goto('/play/points');
    await expect(page.getByTestId('not-enough-coins').first()).toContainText('Not enough coins', { timeout: 40_000 });
    await expect(page.getByRole('button', { name: 'Not enough coins' }).first()).toBeDisabled();
    // the daily reward and the free top-up are both switched off: only the welcome 100 coins are free, so neither button is offered
    await expect(page.getByTestId('not-enough-coins').first()).toContainText('Not enough coins', { timeout: 20_000 });
    await expect(page.getByTestId('not-enough-coins').first().getByRole('button', { name: /Free top-up/ })).toHaveCount(TOPUP_ENABLED ? 1 : 0);
    await expect(page.getByTestId('not-enough-coins').first().getByRole('button', { name: /Daily reward/ })).toHaveCount(DAILY_REWARD_ENABLED ? 1 : 0);
    await noBuy();

    // Teen Patti: every tier is out of reach (the one-time table profile dialog is closed first)
    await page.goto('/teenpatti');
    const setup = page.getByTestId('tp-setup');
    if (await setup.isVisible({ timeout: 20_000 }).catch(() => false)) { await page.getByRole('button', { name: 'Start playing' }).click(); await expect(setup).toBeHidden({ timeout: 20_000 }); }
    await expect(page.getByTestId('not-enough-coins').first()).toContainText('Not enough coins', { timeout: 40_000 });
    await expect(page.getByTestId('not-enough-coins')).toHaveCount(6);
    await noBuy();

    // Aviator: the stake is above the balance
    await page.goto('/aviator');
    await expect(page.getByTestId('bet-panel-1').getByTestId('not-enough-coins')).toContainText('Not enough coins', { timeout: 60_000 });
    await expect(page.getByTestId('bet-panel-1').getByRole('link', { name: 'Deposit' })).toHaveCount(DEPOSITS_ENABLED ? 1 : 0);

    // Roulette: the balance is below the smallest bet
    await page.goto('/roulette');
    await expect(page.getByTestId('not-enough-coins')).toContainText('Not enough coins', { timeout: 60_000 });
    await noBuy();

    // The servers refuse too (user's own login, the same calls the pages make)
    const tok = (await (await page.request.post(`${process.env['SUPABASE_URL']}/auth/v1/token?grant_type=password`, { headers: { apikey: process.env['SUPABASE_PUBLISHABLE_KEY']!, 'Content-Type': 'application/json' }, data: { email, password } })).json()).access_token as string;
    const rpc = async (fn: string, args: object) => { const r = await page.request.post(`${process.env['SUPABASE_URL']}/rest/v1/rpc/${fn}`, { headers: { apikey: process.env['SUPABASE_PUBLISHABLE_KEY']!, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, data: args }); return { ok: r.ok(), body: await r.json().catch(() => null) as any }; };
    await rpc('av_ensure_player', { p_name: `nec${String(stamp).slice(-6)}`, p_currency: 'USD', p_age_confirmed: true });
    await rpc('av_get_state', {});
    const bet = await rpc('av_place_bet', { p_panel: 1, p_amount: 5, p_auto_cashout: null });
    expect(bet.ok).toBe(false); expect(String(bet.body?.message)).toMatch(/Not enough coins|Betting is closed/);
    const sess = await rpc('rl_open_session', {});
    const spin = await rpc('rl_lock_spin', { p_session: sess.body?.sessionId ?? sess.body?.session_id ?? sess.body?.id, p_bets: [{ betType: 'straight', numbers: [17], stake: 1, betLabel: 'x' }], p_client: 'nec', p_key: `nec-${stamp}` });
    expect(spin.ok).toBe(false); expect(String(spin.body?.message)).toMatch(/Insufficient coins|Not enough coins/);
    const room = await loose.rpc('join_social_table', { uid: id, room_code: '', room_kind: 'friends', deal_mode: 1, seats: 2, coins: 100, speed: 30 });
    expect(String(room.error?.message)).toContain('Need 100 coins');
    expect((await loose.from('wallets').select('coins').eq('user_id', id).single()).data.coins).toBe(0);
  } finally {
    await loose.from('coin_ledger').delete().eq('user_id', id);
    await supabaseAdmin.auth.admin.deleteUser(id);
  }
});
