import './env';
import { test, expect, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';
import { WITHDRAWALS_ENABLED } from '../src/game/social-policy';

// Withdrawal flow (needs migration 0017 applied, plus E2E_ADMIN_USER / E2E_ADMIN_PASS).
// One temporary player gets 1,000 coins, asks for ₹200 (coins taken), the admin marks it paid; asks for ₹300, the admin rejects (coins back).
// The temporary player is deleted at the end. Secrets are never printed.
const ADMIN_USER = process.env['E2E_ADMIN_USER'] ?? '';
const ADMIN_PASS = process.env['E2E_ADMIN_PASS'] ?? '';
const NAME = `e2e_test_${Date.now()}`;
const EMAIL = `${NAME}@example.com`;
const PASSWORD = randomBytes(18).toString('base64url');
const ACCOUNT = String(Date.now()).padStart(12, '1').slice(-12); // unique, so the admin row can be found
const loose = supabaseAdmin as any;

async function hydrated(page: Page) {
  await page.waitForFunction(() => {
    const form = document.querySelector('form');
    return !!form && Object.keys(form).some((k) => k.startsWith('__reactProps$'));
  });
}
const coins = async (id: string) => (await supabaseAdmin.from('wallets').select('coins').eq('user_id', id).single()).data?.coins;

test.skip(!WITHDRAWALS_ENABLED, 'withdrawals are switched off in social-policy.ts');
test.skip(!ADMIN_USER || !ADMIN_PASS, 'E2E_ADMIN_USER / E2E_ADMIN_PASS are not set');

test('withdrawal: checks, coins taken, admin pays one and rejects one', async ({ browser }) => {
  const created = await supabaseAdmin.auth.admin.createUser({ email: EMAIL, password: PASSWORD, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: NAME } });
  if (created.error || !created.data.user) throw new Error('could not create the temp player');
  const id = created.data.user.id;
  const playerCtx = await browser.newContext();
  const adminCtx = await browser.newContext();
  try {
    await supabaseAdmin.from('wallets').update({ coins: 1000 }).eq('user_id', id);
    // This player has bought coins once, so the welcome coins are not locked (the lock has its own test below).
    await supabaseAdmin.from('coin_ledger').insert({ user_id: id, amount: 1, reason: 'test purchase', reference: `purchase:e2e-${id}` });
    const page = await playerCtx.newPage();
    page.on('dialog', (d) => void d.accept());
    await page.goto('/auth');
    await hydrated(page);
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));

    await page.goto('/withdraw');
    await expect(page.getByTestId('withdraw-form')).toBeVisible({ timeout: 30_000 });
    const fill = async (amount: string, acc1 = ACCOUNT, acc2 = ACCOUNT, ifsc = 'SBIN0001234', holder = 'Test Player Qa') => {
      await page.getByTestId('w-amount').fill(amount);
      await page.getByLabel('Account holder name').fill(holder);
      await page.getByLabel('Account number', { exact: true }).fill(acc1);
      await page.getByLabel('Re-enter account number').fill(acc2);
      await page.getByLabel('IFSC code').fill(ifsc);
    };

    // Wrong input is refused before anything is sent.
    await page.getByTestId('w-amount').fill('99');
    await expect(page.getByTestId('w-hint')).toContainText('Enter a whole amount from ₹100');
    await fill('200', ACCOUNT, `${ACCOUNT.slice(0, 11)}9`);
    await page.getByTestId('w-submit').click();
    await expect(page.getByRole('status')).toContainText('do not match');
    await fill('200', ACCOUNT, ACCOUNT, 'SBIN1001234');
    await page.getByTestId('w-submit').click();
    await expect(page.getByRole('status')).toContainText('IFSC');
    await fill('600');
    await expect(page.getByTestId('w-hint')).toContainText('1,200 coins');
    await page.getByTestId('w-submit').click();
    await expect(page.getByRole('status')).toContainText('enough coins');
    expect(await coins(id)).toBe(1000);

    // A good request: ₹200 = 400 coins taken at once.
    await fill('200');
    await page.getByTestId('w-submit').click();
    await expect(page.getByTestId('withdraw-waiting')).toBeVisible({ timeout: 30_000 });
    expect(await coins(id)).toBe(600);
    const row = await loose.from('withdrawal_requests').select('*').eq('user_id', id).single();
    expect(row.data).toMatchObject({ coins: 400, amount_paise: 20000, status: 'pending', ifsc: 'SBIN0001234', account_number: ACCOUNT });
    expect((await loose.from('coin_ledger').select('amount').eq('reference', `withdraw:${row.data.id}`).single()).data.amount).toBe(-400);
    // The player sees the masked account only.
    await expect(page.getByTestId('withdraw-row')).toContainText(`••••${ACCOUNT.slice(-4)}`);
    await expect(page.getByTestId('withdraw-row')).not.toContainText(ACCOUNT);

    // A second request while one is waiting is refused by the database.
    const again = await loose.rpc('request_withdrawal', { p_user: id, p_coins: 400, p_holder: 'Test Player Qa', p_account: ACCOUNT, p_ifsc: 'SBIN0001234' });
    expect(again.error?.message).toMatch(/already have a withdrawal/);
    expect(await coins(id)).toBe(600);

    // Admin pays it.
    const admin = await adminCtx.newPage();
    admin.on('dialog', (d) => void d.accept());
    await admin.goto('/auth?admin=true');
    await hydrated(admin);
    await admin.getByLabel('Username').fill(ADMIN_USER);
    await admin.getByLabel('Password').fill(ADMIN_PASS);
    await admin.getByRole('button', { name: 'Sign in' }).click();
    await admin.waitForURL('**/admin');
    await admin.goto('/admin-withdrawals');
    const adminRow = () => admin.getByTestId('pending-withdrawal').filter({ hasText: ACCOUNT });
    await expect(adminRow()).toContainText('SBIN0001234', { timeout: 30_000 });
    await adminRow().getByRole('button', { name: 'Mark paid' }).click();
    await expect(admin.getByRole('status')).toContainText('enter the transfer reference');
    await adminRow().getByLabel('Bank transfer reference').fill('UTR123456789');
    await adminRow().getByRole('button', { name: 'Mark paid' }).click();
    await expect(admin.getByRole('status')).toContainText('Marked paid', { timeout: 30_000 });
    const paid = await loose.from('withdrawal_requests').select('status,payout_reference').eq('id', row.data.id).single();
    expect(paid.data).toMatchObject({ status: 'paid', payout_reference: 'UTR123456789' });
    expect(await coins(id)).toBe(600); // paying does not move coins again

    // A second request, rejected: the coins come back once.
    const second = await loose.rpc('request_withdrawal', { p_user: id, p_coins: 600, p_holder: 'Test Player Qa', p_account: ACCOUNT, p_ifsc: 'SBIN0001234' });
    expect(second.error).toBeNull();
    expect(await coins(id)).toBe(0);
    await admin.reload();
    await expect(adminRow()).toBeVisible({ timeout: 30_000 });
    await adminRow().getByRole('button', { name: 'Reject' }).click();
    await expect(admin.getByRole('status')).toContainText('coins returned', { timeout: 30_000 });
    expect(await coins(id)).toBe(600);
    const refunds = await loose.from('coin_ledger').select('amount').eq('user_id', id).like('reference', 'withdraw-refund:%');
    expect(refunds.data).toEqual([{ amount: 600 }]);

    // A reviewed request cannot be reviewed again.
    const reject2 = await loose.rpc('review_withdrawal', { p_admin: (await supabaseAdmin.from('user_roles').select('user_id').eq('role', 'admin').limit(1).single()).data?.user_id, p_id: second.data, p_action: 'rejected', p_reference: null });
    expect(reject2.error?.message).toMatch(/waiting requests/);
    expect(await coins(id)).toBe(600);
  } finally {
    await playerCtx.close();
    await adminCtx.close();
    await supabaseAdmin.from('player_session_history').delete().eq('user_id', id);
    await supabaseAdmin.from('player_aliases').delete().eq('user_id', id);
    await supabaseAdmin.auth.admin.deleteUser(id);
  }
});

test('the free welcome coins cannot be withdrawn until a first coin purchase', async ({ browser }) => {
  const name = `e2e_test_${Date.now()}_w`;
  const email = `${name}@example.com`;
  const created = await supabaseAdmin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: name } });
  if (created.error || !created.data.user) throw new Error('could not create the temp player');
  const id = created.data.user.id;
  const ctx = await browser.newContext();
  try {
    await supabaseAdmin.from('wallets').update({ coins: 1000 }).eq('user_id', id); // 100 of them are the locked welcome coins
    const page = await ctx.newPage();
    page.on('dialog', (d) => void d.accept());
    await page.goto('/auth');
    await hydrated(page);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));
    await page.goto('/withdraw');
    await expect(page.getByTestId('welcome-locked')).toContainText('100');
    await expect(page.getByTestId('w-hint')).toContainText('up to ₹450');
    await page.getByTestId('w-amount').fill('451');
    await page.getByLabel('Account holder name').fill('Test Player Qa');
    await page.getByLabel('Account number', { exact: true }).fill(ACCOUNT);
    await page.getByLabel('Re-enter account number').fill(ACCOUNT);
    await page.getByLabel('IFSC code').fill('SBIN0001234');
    await page.getByTestId('w-submit').click();
    await expect(page.getByRole('status')).toContainText('welcome coins');
    expect(await coins(id)).toBe(1000);
    // The same check in the database (once migration 0023 is applied; before that the app check above is the guard).
    if (process.env['E2E_MIGRATION_0023'] === '1') {
      const direct = await loose.rpc('request_withdrawal', { p_user: id, p_coins: 902, p_holder: 'Test Player Qa', p_account: ACCOUNT, p_ifsc: 'SBIN0001234' });
      expect(direct.error).not.toBeNull();
      expect(await coins(id)).toBe(1000);
    }
  } finally {
    await ctx.close();
    await supabaseAdmin.from('player_session_history').delete().eq('user_id', id);
    await supabaseAdmin.from('player_aliases').delete().eq('user_id', id);
    await supabaseAdmin.auth.admin.deleteUser(id);
  }
});
