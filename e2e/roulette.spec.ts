import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';
import { WELCOME_CREDIT } from '../src/game/coin-policy';

// Roulette inside the platform (needs migration 0026 and VITE_ROULETTE=on in .env.development.local). Free practice chips only.
//  sign in -> 100 practice chips credited once -> start a round -> bet 10 on one number -> spin -> the round is settled once:
//  wallet = 100 - 10 + payout, the ledger and the result are recorded, the seed hash was shown before the spin. The temporary player is deleted.
const loose = supabaseAdmin as any;
test('Roulette: practice chips once, bet, spin, settled once, recorded', async ({ page }) => {
  test.setTimeout(180_000);
  const probe = await loose.from('rl_config').select('id').limit(1);
  test.skip(!!probe.error, 'needs migration 0026');
  const name = `e2e_test_${Date.now()}_rl`;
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

    await page.goto('/roulette');
    await expect(page.getByText('Available coins')).toBeVisible({ timeout: 40_000 });
    await expect.poll(async () => Number((await loose.from('wallets').select('coins').eq('user_id', id).maybeSingle()).data?.coins ?? -1), { timeout: 30_000 }).toBe(WELCOME_CREDIT);
    await page.reload();
    await expect(page.getByText('Available coins')).toBeVisible({ timeout: 40_000 });
    expect((await loose.from('rl_transactions').select('amount').eq('user_id', id).eq('tx_type', 'registration_bonus')).data).toEqual([]); // one welcome only, in the one wallet

    await page.getByRole('button', { name: /Start Betting Round/ }).click();
    await expect(page.getByText(/Seed commitment: [0-9a-f]{64}/)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Bet on 17' }).click();
    await expect(page.getByText('Current bets · 1')).toBeVisible();
    await page.getByRole('button', { name: /Spin Royal Wheel/ }).click();

    // the spin takes ~10 s, then the round is settled
    await expect.poll(async () => (await loose.from('rl_settlements').select('stake,payout,balance_after').eq('user_id', id)).data?.length ?? 0, { timeout: 90_000, intervals: [2000] }).toBe(1);
    const s = (await loose.from('rl_settlements').select('stake,payout,balance_after,round_id').eq('user_id', id).single()).data;
    expect(Number(s.stake)).toBe(10);
    const wallet = Number((await loose.from('wallets').select('coins').eq('user_id', id).single()).data.coins);
    expect(wallet).toBe(WELCOME_CREDIT - 10 + Number(s.payout));
    expect([0, 360]).toContain(Number(s.payout)); // a straight-up number pays 35 to 1 (stake back + 350) or nothing
    const types = ((await loose.from('rl_transactions').select('tx_type').eq('user_id', id)).data as { tx_type: string }[]).map((t) => t.tx_type);
    expect(types).toContain('bet_reserve'); expect(types.some((t) => t === 'bet_win' || t === 'bet_loss')).toBe(true);
    const round = (await loose.from('rl_rounds').select('status,winning_number,server_seed_hash').eq('id', s.round_id).single()).data;
    expect(round.status).toBe('completed');
    // a completed round cannot be changed (append-only)
    const tamper = await loose.from('rl_rounds').update({ winning_number: 0 }).eq('id', s.round_id);
    expect(tamper.error).not.toBeNull();

    await page.goto('/roulette/fairness');
    await expect(page.getByRole('heading', { name: /Fairness/ })).toBeVisible({ timeout: 20_000 });
  } finally {
    await supabaseAdmin.auth.admin.deleteUser(id);
  }
});
