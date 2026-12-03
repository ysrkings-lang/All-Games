import './env';
import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Phones and tablets: no sideways scroll on any page at 360 / 390 / 768 / 1024 / 1366, and the bottom bar only where it belongs.
// Real database: ONE temporary player, deleted at the end.
const WIDTHS = [360, 390, 768, 1024, 1366];
const PUBLIC = ['/', '/faq', '/terms', '/privacy', '/auth'];
const AUTHED = ['/rummy', '/teenpatti', '/aviator', '/roulette', '/wallet', '/profile', '/deposit', '/withdraw', '/tournaments', '/social', '/clubs', '/help', '/history', '/transactions', '/referrals', '/dashboard'];

test('no sideways scroll on any page at every width; the bottom bar shows only on ordinary phone pages', async ({ page }) => {
  test.setTimeout(600_000);
  const created = await supabaseAdmin.auth.admin.createUser({ email: `e2e_test_${Date.now()}_mp@example.com`, password: randomBytes(18).toString('base64url'), email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: 'e2e_mp' } });
  if (created.error || !created.data.user) throw new Error('could not create the temp player');
  const id = created.data.user.id; const email = created.data.user.email!;
  const password = randomBytes(18).toString('base64url');
  await supabaseAdmin.auth.admin.updateUserById(id, { password });
  const wide: string[] = [];
  const check = async (p: string, w: number) => {
    await page.setViewportSize({ width: w, height: w < 700 ? 800 : 900 });
    await page.goto(p, { waitUntil: 'networkidle' }).catch(() => undefined);
    await page.waitForTimeout(300);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    if (sw > w + 1) wide.push(`${p} @${w}: ${sw}px`);
  };
  try {
    for (const p of PUBLIC) for (const w of WIDTHS) await check(p, w);
    await page.goto('/auth');
    await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
    await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));
    for (const p of AUTHED) for (const w of WIDTHS) await check(p, w);
    expect(wide).toEqual([]);

    // bottom bar: phones only, ordinary pages only
    await page.setViewportSize({ width: 390, height: 800 });
    for (const p of ['/', '/wallet', '/profile']) { await page.goto(p); await expect(page.getByTestId('bottom-nav')).toBeVisible({ timeout: 20_000 }); }
    for (const p of ['/aviator', '/roulette']) { await page.goto(p); await page.waitForTimeout(500); await expect(page.getByTestId('bottom-nav')).toHaveCount(0); }
    await page.setViewportSize({ width: 1024, height: 800 }); await page.goto('/wallet'); await expect(page.getByTestId('bottom-nav')).toBeHidden();
  } finally {
    await supabaseAdmin.auth.admin.deleteUser(id).catch(() => undefined);
  }
});
