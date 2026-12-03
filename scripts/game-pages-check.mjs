// Opens each game's own page as ONE temporary test player (deleted at the end) and reports what is on it. Prints no secrets.
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
process.loadEnvFile('.env.local');
const base = process.env.BASE_URL ?? 'http://localhost:8080';
const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const email = `e2e_test_pages_${Date.now()}@example.com`; const password = randomBytes(18).toString('base64url');
const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: 'e2e_pages' } });
if (created.error) throw new Error('could not create temp player');
const b = await chromium.launch();
try {
  const page = await (await b.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  await page.goto(base + '/auth'); await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); });
  await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password); await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/auth'), { timeout: 30000 });
  const PAGES = [
    ['Rummy', '/rummy'], ['Aviator', '/aviator'], ['Aviator account', '/aviator/account'], ['Aviator fairness', '/aviator/fairness'],
    ['Roulette', '/roulette'], ['Roulette history', '/roulette/history'], ['Roulette fairness', '/roulette/fairness'],
    ['Teen Patti', '/teenpatti'], ['Teen Patti history', '/teenpatti/history'], ['Teen Patti wallet', '/teenpatti/wallet'],
  ];
  for (const [name, path] of PAGES) {
    await page.goto(base + path, { waitUntil: 'networkidle' }).catch(() => undefined); await page.waitForTimeout(900);
    const r = await page.evaluate(() => ({
      path: location.pathname, title: document.title,
      h1: (document.querySelector('h1')?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50),
      h2: [...document.querySelectorAll('h2')].slice(0, 3).map((h) => (h.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 28)),
      error: /This page didn't load/.test(document.body.innerText) ? 'ERROR PAGE' : '',
      buttons: document.querySelectorAll('button').length,
    }));
    console.log(`${name.padEnd(20)} ${r.path.padEnd(22)} ${r.error || 'ok'.padEnd(2)} | h1="${r.h1}" | h2=${JSON.stringify(r.h2)} | buttons=${r.buttons}`);
  }
} finally { await b.close(); await admin.auth.admin.deleteUser(created.data.user.id).catch(() => undefined); }
