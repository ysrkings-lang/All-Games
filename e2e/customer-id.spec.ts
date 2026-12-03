import './env';
import { test, expect, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { supabaseAdmin } from '../src/integrations/supabase/client.server';

// Needs migration 0018 applied (customer IDs). Run with E2E_MIGRATION_0018=1 after it is applied; skipped otherwise ("needs migration").
// Also needs E2E_ADMIN_USER / E2E_ADMIN_PASS. Creates two temporary players and deletes them afterwards. Secrets are never printed.
const HAVE = process.env['E2E_MIGRATION_0018'] === '1' && !!process.env['E2E_ADMIN_USER'] && !!process.env['E2E_ADMIN_PASS'];
test.skip(!HAVE, 'needs migration 0018 (set E2E_MIGRATION_0018=1) and the admin login');
const loose = supabaseAdmin as any;
const PATTERN = /^YG\d{6}$/;
const stamp = Date.now();

async function hydrated(page: Page) {
  await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
}
async function makeUser(name: string | null) {
  const password = randomBytes(18).toString('base64url');
  const email = `e2e_test_${stamp}_${randomBytes(3).toString('hex')}@example.com`;
  const r = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, ...(name ? { user_metadata: { display_name: name } } : {}) });
  if (r.error || !r.data.user) throw new Error('could not create a temp player');
  return { id: r.data.user.id, email, password };
}

test('customer IDs: format, uniqueness, permanence, default names, search, and the profile page', async ({ browser }) => {
  const a = await makeUser(null), b = await makeUser(`e2e_test_${stamp}_named`);
  const ctx = await browser.newContext();
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  const adminCtx = await browser.newContext();
  try {
    const rows = await loose.from('profiles').select('id,customer_id,display_name').in('id', [a.id, b.id]);
    const byId = new Map<string, { customer_id: string; display_name: string }>(rows.data.map((r: any) => [r.id, r]));
    const ida = byId.get(a.id)!.customer_id, idb = byId.get(b.id)!.customer_id;
    // Format, and the database made them (a new one is bigger than the last one).
    expect(ida).toMatch(PATTERN); expect(idb).toMatch(PATTERN);
    expect(Number(idb.slice(2))).toBeGreaterThan(Number(ida.slice(2)));
    // Default name for a player with no name; a chosen name is kept.
    expect(byId.get(a.id)!.display_name).toBe(`Player ${ida}`);
    expect(byId.get(b.id)!.display_name).toBe(`e2e_test_${stamp}_named`);
    // Unique across everybody.
    const all = await loose.from('profiles').select('customer_id');
    expect(new Set(all.data.map((r: any) => r.customer_id)).size).toBe(all.data.length);
    expect(all.data.every((r: any) => PATTERN.test(r.customer_id))).toBe(true);
    // Permanent: changing it is refused (even with the service role); changing anything else still works.
    const change = await loose.from('profiles').update({ customer_id: 'YG999999' }).eq('id', a.id);
    expect(change.error?.message).toMatch(/permanent/);
    expect((await loose.from('profiles').select('customer_id').eq('id', a.id).single()).data.customer_id).toBe(ida);
    expect((await loose.from('profiles').update({ display_name: `e2e_test_${stamp}_renamed` }).eq('id', a.id)).error).toBeNull();
    // The private table alias of a new player follows the same pattern.
    await loose.from('player_aliases').insert({ user_id: b.id });
    expect((await loose.from('player_aliases').select('alias').eq('user_id', b.id).single()).data.alias).toBe(`Player ${idb}`);

    // The player sees the ID on the profile page and the dashboard, and Copy puts it on the clipboard.
    const page = await ctx.newPage();
    await page.goto('/auth'); await hydrated(page);
    await page.getByLabel('Email').fill(a.email); await page.getByLabel('Password').fill(a.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/auth'));
    for (const path of ['/profile', '/dashboard']) {
      await page.goto(path);
      await expect(page.getByTestId('customer-id')).toHaveText(ida, { timeout: 30_000 });
    }
    await page.getByTestId('copy-customer-id').click();
    await expect(page.getByTestId('copy-customer-id')).toContainText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ida);

    // Admin: Players tab shows the ID and a full-ID search finds exactly that player; so does the Logins tab.
    const admin = await adminCtx.newPage();
    await admin.goto('/auth?admin=true'); await hydrated(admin);
    await admin.getByLabel('Username').fill(process.env['E2E_ADMIN_USER']!); await admin.getByLabel('Password').fill(process.env['E2E_ADMIN_PASS']!);
    await admin.getByRole('button', { name: 'Sign in' }).click();
    await admin.waitForURL('**/admin');
    await admin.getByRole('tab', { name: 'Players' }).click();
    await admin.getByLabel('Search player ID').fill(ida);
    await expect(admin.getByTestId('player-customer-id')).toHaveCount(1, { timeout: 30_000 });
    await expect(admin.getByTestId('player-customer-id')).toHaveText(ida);
    await admin.getByLabel('Search player ID').fill(ida.toLowerCase());
    await expect(admin.getByTestId('player-customer-id')).toHaveText(ida, { timeout: 30_000 });
    await admin.getByRole('tab', { name: 'Logins' }).click();
    await admin.getByLabel('Search login history by player').fill(ida);
    await expect(admin.getByTestId('login-customer-id').first()).toHaveText(ida, { timeout: 30_000 });
    expect(await admin.getByTestId('login-customer-id').evaluateAll((els, want) => els.every((e) => e.textContent === want), ida)).toBe(true);
  } finally {
    await ctx.close(); await adminCtx.close();
    for (const u of [a, b]) {
      await supabaseAdmin.from('player_session_history').delete().eq('user_id', u.id);
      await loose.from('player_aliases').delete().eq('user_id', u.id);
      await supabaseAdmin.auth.admin.deleteUser(u.id);
    }
  }
});
