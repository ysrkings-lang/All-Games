// Gives ONE temporary test player ledger lines in the reference formats the four games really use, opens /dashboard as that player and prints what the
// "My results in every game" section shows. Deletes the player (and its ledger, ON DELETE CASCADE) at the end. Prints no secrets.
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
process.loadEnvFile('.env.local');
const base = process.env.BASE_URL ?? 'http://localhost:8080';
const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const email = `e2e_test_results_${Date.now()}@example.com`; const password = randomBytes(18).toString('base64url');
const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: 'e2e_results' } });
if (created.error) throw new Error('could not create temp player');
const uid = created.data.user.id;
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const [r1, r2, a1, a2, l1, t1] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const lines = [
  [`rummy-win:${r1}:${uid}`, 20, 'rummy win', 600], [`rummy-loss:${r2}:${uid}`, -25, 'rummy loss', 500],
  [`av-bet:${a1}`, -10, 'Aviator bet', 400], [`av-win:${a1}`, 30, 'Aviator win', 399], [`av-bet:${a2}`, -10, 'Aviator bet', 350],
  [`rl-bet:${l1}`, -50, 'Roulette bet', 300], [`rl-win:${l1}`, 20, 'Roulette win', 299],
  [`tp:bet:${t1}:0:1:0`, -10, 'Teen Patti bet', 200], [`tp:win:${t1}:${uid}`, 60, 'Teen Patti win', 199],
  [`daily:2026-12-01:${uid}`, 20, 'Daily reward', 100],     // not a game result: must not appear
];
for (const [reference, amount, reason, min] of lines) { const r = await admin.from('coin_ledger').insert({ user_id: uid, amount, reason, reference, created_at: ago(min) }); if (r.error) throw new Error('ledger insert failed: ' + r.error.message.slice(0, 80)); }
const b = await chromium.launch();
try {
  const page = await (await b.newContext({ viewport: { width: 1366, height: 1000 } })).newPage();
  await page.goto(base + '/auth'); await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
  await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password); await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/auth'), { timeout: 30000 });
  await page.goto(base + '/dashboard'); await page.getByTestId('game-results').waitFor({ timeout: 30000 });
  const out = await page.evaluate(() => ({
    nets: Object.fromEntries(['rummy', 'teenpatti', 'aviator', 'roulette'].map((g) => [g, document.querySelector(`[data-testid="gr-net-${g}"]`)?.textContent])),
    total: document.querySelector('[data-testid="gr-total"]')?.textContent,
    rows: [...document.querySelectorAll('[data-testid="gr-row"]')].map((r) => r.textContent.replace(/\s+/g, ' ')),
  }));
  console.log('NET per game:', JSON.stringify(out.nets)); console.log('TOTAL:', out.total); console.log('ROWS (' + out.rows.length + '):'); out.rows.forEach((r) => console.log('  ' + r));
  mkdirSync('test-results/design', { recursive: true });
  await page.getByTestId('game-results').screenshot({ path: 'test-results/design/dashboard-results.png' });
} finally { await b.close(); await admin.auth.admin.deleteUser(uid).catch(() => undefined); }
