import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';
import { WELCOME_CREDIT } from '../src/game/coin-policy';

// Teen Patti inside the platform (needs migration 0024 and VITE_TEEN_PATTI=on in .env.development.local):
// sign in with the platform login -> 25,000 free chips are credited ONCE -> lobby shows the 6 tiers -> sit -> computers are tagged AI
// -> deal -> pack -> the round finishes -> history shows it. The temporary player is deleted at the end.
const loose = supabaseAdmin as any;
test('Teen Patti: free chips once, sit, computers marked AI, a hand is played and recorded', async ({ page }) => {
  test.setTimeout(420_000);
  const probe = await loose.from('tp_modes').select('id').limit(1);
  test.skip(!!probe.error, 'needs migration 0024');
  // Start from a clean table: a run that timed out earlier can leave a half-finished game behind.
  const lounge = (await loose.from('tp_tables').select('id').eq('name', 'Beginner').single()).data;
  await loose.from('tp_rounds').update({ status: 'cancelled' }).in('status', ['playing', 'showdown']).eq('table_id', lounge.id);
  await loose.from('tp_seats').delete().eq('table_id', lounge.id);
  await loose.from('tp_tables').update({ status: 'waiting', current_round_id: null }).eq('id', lounge.id);
  const name = `e2e_test_${Date.now()}_tp`;
  const email = `${name}@example.com`; const password = randomBytes(18).toString('base64url');
  const created = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: name } });
  if (created.error || !created.data.user) throw new Error('could not create the temp player');
  const id = created.data.user.id;
  let tableId = '';
  try {
    await page.goto('/auth');
    await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
    await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));

    await page.goto('/teenpatti');
    // first visit: the one-time table profile (username + avatar)
    await expect(page.getByTestId('tp-setup')).toBeVisible({ timeout: 30_000 });
    await page.getByLabel('Diamond Duke').click();
    await page.getByRole('button', { name: 'Start playing' }).click();
    await expect(page.getByTestId('tp-setup')).toBeHidden({ timeout: 20_000 });
    expect((await (supabaseAdmin as any).from('tp_players').select('avatar_id').eq('id', id).single()).data.avatar_id).toBe('diamond-duke');
    await expect(page.getByText('Teen Patti Lobby')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: /Sit & Play/ })).toHaveCount(6, { timeout: 30_000 }); // the six tiers
    // One wallet: the balance is the welcome coins, credited once; Teen Patti adds no welcome of its own
    await page.reload();
    await expect(page.getByText('Teen Patti Lobby')).toBeVisible({ timeout: 30_000 });
    const welcome = await loose.from('tp_wallet_transactions').select('amount').eq('user_id', id).eq('type', 'welcome_bonus');
    expect(welcome.data).toEqual([]);
    expect(Number((await loose.from('wallets').select('coins').eq('user_id', id).single()).data.coins)).toBe(WELCOME_CREDIT);

    // sit at the first table: the other seats are computers and say so
    // the Beginner tier (Classic, entry 100, boot 10): the 100-coin welcome is exactly enough to sit
    await page.getByRole('heading', { name: 'Beginner' }).locator('xpath=ancestor::div[.//button[contains(., "Sit")]][1]').getByRole('button', { name: /Sit & Play/ }).click();
    await page.waitForURL('**/teenpatti/table/**');
    tableId = page.url().split('/table/')[1]!.split(/[?#]/)[0]!;
    await page.getByRole('button', { name: 'Take a Seat' }).click();
    await expect(page.getByText('AI', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await loose.from('tp_seats').select('user_id').eq('user_id', id)).data?.length ?? 0, { timeout: 30_000 }).toBe(1);
    const bots = (await loose.from('tp_seats').select('is_bot').eq('is_bot', true)).data ?? [];
    expect(bots.length).toBeGreaterThan(0);

    // deal, then fold: the computers finish the round
    // the "Seated" notice can sit on top of the Deal button, so press it directly
    await page.getByRole('button', { name: 'Deal New Hand' }).dispatchEvent('click');
    await expect(page.getByRole('button', { name: 'Pack' })).toBeEnabled({ timeout: 90_000 }); // the computers may act first
    await page.getByRole('button', { name: 'Pack' }).click();
    await expect.poll(async () => (await loose.from('tp_history').select('result').eq('user_id', id)).data?.length ?? 0, { timeout: 240_000, intervals: [3000] }).toBeGreaterThan(0);
    const h = (await loose.from('tp_history').select('result,chips_delta').eq('user_id', id)).data[0];
    expect(['pack', 'loss', 'win']).toContain(h.result);

    await page.goto('/teenpatti/history');
    await expect(page.getByText('Beginner').first()).toBeVisible({ timeout: 30_000 });
  } finally {
    // leave the table as new: no seats, no running round
    await loose.from('tp_rounds').update({ status: 'cancelled' }).in('status', ['playing', 'showdown']).eq('table_id', tableId);
    if (tableId) { await loose.from('tp_seats').delete().eq('table_id', tableId); await loose.from('tp_tables').update({ status: 'waiting', current_round_id: null }).eq('id', tableId); }
    await supabaseAdmin.auth.admin.deleteUser(id);
  }
});
