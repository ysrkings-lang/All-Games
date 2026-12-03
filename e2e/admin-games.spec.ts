import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Admin -> Games tab (needs migrations 0024-0026 and the three game flags on in .env.development.local).
// A temporary admin and a temporary player are created and deleted afterwards. Free chips only.
const loose = supabaseAdmin as any;
test('Admin Games tab: players listed, Teen Patti chips adjusted and recorded, suspend/activate, Roulette pause/reopen', async ({ page }) => {
  test.setTimeout(180_000);
  const probe = await loose.from('tp_players').select('id').limit(1);
  test.skip(!!probe.error, 'needs migration 0024');
  const stamp = Date.now(); const password = randomBytes(18).toString('base64url');
  const mk = async (tag: string) => { const r = await supabaseAdmin.auth.admin.createUser({ email: `e2e_test_${stamp}_${tag}@example.com`, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_${tag}_${stamp}` } }); if (r.error || !r.data.user) throw new Error('could not create a temp user'); return r.data.user.id; };
  const adminId = await mk('adm'); const playerId = await mk('ply');
  let wasActive = true;
  try {
    await loose.from('user_roles').upsert({ user_id: adminId, role: 'admin' });
    await loose.from('profiles').upsert({ id: playerId, display_name: `e2e_ply_${stamp}` }, { onConflict: 'id', ignoreDuplicates: true });
    await loose.from('tp_players').upsert({ id: playerId, username: `e2eply${stamp}`.slice(0, 20), display_name: `e2e_ply_${stamp}`, chips: 1000 });
    await loose.from('wallets').update({ coins: 1000 }).eq('user_id', playerId);
    const cfg = await loose.from('rl_config').select('is_active').eq('id', 1).maybeSingle(); wasActive = cfg.data?.is_active ?? true;

    await page.goto('/auth');
    await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
    await page.getByLabel('Email').fill(`e2e_test_${stamp}_adm@example.com`); await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));
    await page.goto('/admin/legacy');
    await page.getByRole('tab', { name: 'Games' }).click();
    await expect(page.getByTestId('admin-games')).toBeVisible({ timeout: 30_000 });
    await page.getByLabel('Find a player').fill(`e2e_ply_${stamp}`);
    await expect(page.getByText(`@e2eply${stamp}`.slice(0, 20))).toBeVisible();

    await page.getByLabel(`Chips for e2e_ply_${stamp}`).fill('500');
    await page.getByLabel(`Reason for e2e_ply_${stamp}`).fill('test credit');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByText('Saved.')).toBeVisible({ timeout: 20_000 });
    expect((await loose.from('wallets').select('coins').eq('user_id', playerId).single()).data.coins).toBe(1500); // the ONE wallet
    const tx = (await loose.from('tp_wallet_transactions').select('type,amount,created_by').eq('user_id', playerId)).data;
    expect(tx).toEqual([{ type: 'admin_credit', amount: 500, created_by: adminId }]);

    await page.getByRole('button', { name: /Active · suspend/ }).click();
    await expect(page.getByRole('button', { name: /suspended · activate/ })).toBeVisible({ timeout: 20_000 });
    expect((await loose.from('tp_players').select('status').eq('id', playerId).single()).data.status).toBe('suspended');

    await page.getByRole('button', { name: 'Roulette' }).click();
    await page.getByRole('button', { name: /pause table|reopen table/ }).click();
    await expect.poll(async () => (await loose.from('rl_config').select('is_active').eq('id', 1).single()).data.is_active, { timeout: 20_000 }).toBe(!wasActive);
    await page.getByRole('button', { name: 'Aviator' }).click();
    await expect(page.getByText('Aviator settings')).toBeVisible();
  } finally {
    await loose.from('rl_config').update({ is_active: wasActive }).eq('id', 1);
    await loose.from('user_roles').delete().eq('user_id', adminId).eq('role', 'admin');
    await loose.from('tp_wallet_transactions').delete().eq('user_id', playerId);
    await loose.from('coin_ledger').delete().eq('user_id', playerId);
    await loose.from('tp_players').delete().eq('id', playerId);
    await supabaseAdmin.auth.admin.deleteUser(playerId); await supabaseAdmin.auth.admin.deleteUser(adminId);
  }
});
