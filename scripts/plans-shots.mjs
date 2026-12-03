// Screenshots of the table-level picker (signed out) and the deposit plans (signed in as ONE temporary test player, deleted at the end).
// node scripts/plans-shots.mjs <outDir>      Never prints secrets.
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
process.loadEnvFile('.env.local');
const out = process.argv[2] ?? 'test-results/plans'; mkdirSync(out, { recursive: true });
const base = process.env.BASE_URL ?? 'http://localhost:8080';
const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const email = `e2e_test_plans_${Date.now()}@example.com`; const password = randomBytes(18).toString('base64url');
const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: 'e2e_plans' } });
if (created.error) throw new Error('could not create temp player');
const b = await chromium.launch();
try {
  const page = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  const hydrated = () => page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
  const overflow = (w) => page.evaluate((w) => document.documentElement.scrollWidth > w + 1, w);
  for (const w of [390, 1366]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto(base + '/rummy', { waitUntil: 'networkidle' }); await hydrated();
    await page.getByTestId('play-points').click(); await page.waitForSelector('[data-testid="level-5"]');
    const n = await page.locator('[data-testid^="level-"]').count();
    await page.locator('#table-level-label').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${out}/levels-${w}.png`, fullPage: true });
    console.log(`levels @${w}: ${n} buttons, sideways scroll: ${await overflow(w)}`);
  }
  await page.goto(base + '/auth'); await hydrated();
  await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password); await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/auth'), { timeout: 30000 });
  for (const w of [390, 1366]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto(base + '/deposit', { waitUntil: 'networkidle' }); await page.waitForSelector('[data-testid="amount-5"]');
    const n = await page.locator('[data-testid^="amount-"]').count();
    await page.screenshot({ path: `${out}/deposit-${w}.png`, fullPage: true });
    console.log(`deposit @${w}: ${n} plan buttons, sideways scroll: ${await overflow(w)}`);
  }
} finally { await b.close(); await admin.auth.admin.deleteUser(created.data.user.id).catch(() => undefined); }
