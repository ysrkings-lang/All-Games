import './env';
import { test, expect, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Phase 2 admin area. Real database, two temporary users (one admin, one normal player); the admin role is removed afterwards.
//  - the admin can open every section   - a normal player gets the 403 page   - the mobile drawer works
//  - the support flow (ticket -> admin reply -> player sees it) runs only when migration 0035 is applied
const loose = supabaseAdmin as any;
const stamp = Date.now(); const password = randomBytes(18).toString('base64url');
const users = { admin: { id: '', email: `e2e_test_${stamp}_adm@example.com` }, player: { id: '', email: `e2e_test_${stamp}_pl@example.com` } };
const SECTIONS: [string, string][] = [
  ['/admin', 'Overview'], ['/admin/players', 'Players'], ['/admin/games/rummy', 'Rummy'], ['/admin/games/teenpatti', 'Teen Patti'],
  ['/admin/games/aviator', 'Aviator'], ['/admin/games/roulette', 'Roulette'], ['/admin/wallet', 'Wallet'], ['/admin/deposits', 'Payments'],
  ['/admin/cashouts', 'Withdrawals'], ['/admin/tournaments', 'Tournaments'], ['/admin/support', 'Support'], ['/admin/audit', 'Audit'], ['/admin/settings', 'Settings'],
  ['/admin/analytics', 'Analytics'], ['/admin/health', 'Health'], ['/admin/errors', 'Errors'], ['/admin/fraud', 'Fraud'], ['/admin/social', 'Social'],
];
async function signIn(page: Page, email: string) {
  await page.goto('/auth');
  await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
  await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/auth'));
}
test.beforeAll(async () => {
  for (const [k, u] of Object.entries(users)) {
    const r = await supabaseAdmin.auth.admin.createUser({ email: u.email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: `e2e_${k}_${stamp}` } });
    if (r.error || !r.data.user) throw new Error('could not create a temp user'); u.id = r.data.user.id;
  }
  const g = await loose.from('user_roles').upsert({ user_id: users.admin.id, role: 'admin' }); if (g.error) throw new Error('could not make the test admin');
});
test.afterAll(async () => {
  await loose.from('user_roles').delete().eq('user_id', users.admin.id).eq('role', 'admin');
  for (const u of Object.values(users)) if (u.id) await supabaseAdmin.auth.admin.deleteUser(u.id).catch(() => undefined);
});

test('the admin can open every section', async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, users.admin.email);
  for (const [path] of SECTIONS) {
    await page.goto(path);
    await expect(page.getByTestId('admin-content'), path).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId('admin-403'), path).toHaveCount(0);
  }
});
test('a normal player gets the 403 page', async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, users.player.email);
  for (const path of ['/admin', '/admin/players', '/admin/wallet', '/admin/settings']) {
    await page.goto(path);
    await expect(page.getByTestId('admin-403'), path).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId('admin-content')).toHaveCount(0);
  }
});
test('the mobile drawer opens and navigates', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 800 });
  await signIn(page, users.admin.email);
  await page.goto('/admin');
  await expect(page.getByTestId('admin-content')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId('admin-drawer')).toHaveCount(0);
  await page.getByTestId('admin-menu-button').click();
  await expect(page.getByTestId('admin-drawer')).toBeVisible();
  await page.getByTestId('admin-drawer').getByRole('link', { name: 'Wallet' }).click();
  await expect(page).toHaveURL(/\/admin\/wallet/);
});
test('support: player ticket -> admin reply -> player sees it (needs migration 0035)', async ({ browser }) => {
  test.setTimeout(180_000);
  const probe = await loose.from('support_tickets').select('id').limit(1);
  test.skip(!!probe.error, 'needs migration 0035_admin.sql (not applied yet)');
  const pc = await browser.newContext(); const ac = await browser.newContext(); const p = await pc.newPage(); const a = await ac.newPage();
  try {
    await signIn(p, users.player.email); await p.goto('/help');
    await p.getByLabel('Subject').fill('e2e help'); await p.getByLabel('Your message').fill('Please help me with a test.');
    await p.getByRole('button', { name: 'Send' }).click();
    await expect(p.getByTestId('my-ticket').first()).toContainText('e2e help', { timeout: 30_000 });
    await signIn(a, users.admin.email); await a.goto('/admin/support');
    await a.getByText('e2e help').first().click();
    await a.getByLabel(/reply/i).first().fill('We are on it.'); await a.getByRole('button', { name: /^Send|Reply/ }).first().click();
    await p.reload(); await p.getByText('e2e help').first().click();
    await expect(p.getByTestId('my-thread')).toContainText('We are on it.', { timeout: 30_000 });
    const audit = await loose.from('admin_audit').select('action').eq('admin_id', users.admin.id); expect((audit.data ?? []).length).toBeGreaterThan(0);
  } finally {
    await loose.from('support_tickets').delete().eq('user_id', users.player.id); await pc.close(); await ac.close();
  }
});

test('the public health address answers 200 with no private data; the admin Health page shows the monitor', async ({ page, request }) => {
  test.setTimeout(120_000);
  const r = await request.get('/api/health'); expect(r.status()).toBe(200);
  const body = await r.json(); expect(Object.keys(body).sort()).toEqual(['ok', 'version']); expect(body.ok).toBe(true);
  const raw = JSON.stringify(body); expect(raw).not.toMatch(/@|supabase|key|token|secret|password/i);
  await signIn(page, users.admin.email); await page.goto('/admin/health');
  await expect(page.getByTestId('admin-health')).toBeVisible({ timeout: 45_000 }); await expect(page.getByTestId('h-db')).toContainText('ms', { timeout: 30_000 });
  await page.goto('/admin/analytics'); await expect(page.getByTestId('admin-analytics')).toBeVisible({ timeout: 45_000 });
  await page.getByRole('tab', { name: 'Coins (virtual)' }).click(); await expect(page.getByTestId('coin-cards')).toBeVisible({ timeout: 45_000 }); // the coin ledger exists without 0037
  await page.getByRole('tab', { name: 'Payments (₹)' }).click(); await expect(page.getByTestId('rupee-cards')).toBeVisible({ timeout: 45_000 });
});
