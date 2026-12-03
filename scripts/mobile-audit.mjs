// Mobile/tablet audit: node scripts/mobile-audit.mjs <outDir> [--shots]
// Creates ONE temporary player (deleted at the end), signs in through the form, then for every page x width:
// no sideways scroll, tap targets >= 44px, text >= 14px, and (with --shots) a full-page screenshot. Never prints secrets.
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
process.loadEnvFile('.env.local');
const out = process.argv[2] ?? 'test-results/mobile'; const shots = process.argv.includes('--shots');
const base = process.env.BASE_URL ?? 'http://localhost:8080';
mkdirSync(out, { recursive: true });
const WIDTHS = [360, 390, 768, 1024, 1366];
const PUBLIC = ['/', '/faq', '/terms', '/privacy', '/auth'];
const AUTHED = ['/rummy', '/teenpatti', '/aviator', '/roulette', '/wallet', '/profile', '/coins', '/deposit', '/withdraw', '/tournaments', '/social', '/clubs', '/help', '/history', '/transactions', '/referrals', '/dashboard'];
const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const email = `e2e_test_mobile_${Date.now()}@example.com`; const password = randomBytes(18).toString('base64url');
const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { test_user: true }, user_metadata: { display_name: 'e2e_mobile' } });
if (created.error) throw new Error('could not create temp player');
const uid = created.data.user.id;
const results = [];
const b = await chromium.launch();
try {
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 } }); const page = await ctx.newPage();
  const slug = (p) => (p === '/' ? 'home' : p.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, ''));
  async function audit(p, w) {
    await page.setViewportSize({ width: w, height: w < 700 ? 800 : 900 });
    await page.goto(base + p, { waitUntil: 'networkidle' }).catch(() => undefined);
    await page.waitForTimeout(500);
    const url = new URL(page.url()).pathname;
    const r = await page.evaluate((w) => {
      const vis = (el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0 && +s.opacity > 0; };
      const name = (el) => `${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''}:${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24)}`;
      const small = [];
      for (const el of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=menuitem]')) {
        if (!vis(el)) continue;
        // inline links inside running text are exempt (WCAG 2.5.8)
        if (el.tagName === 'A' && el.closest('p, li') && getComputedStyle(el).display === 'inline') continue;
        const r = el.getBoundingClientRect(); if (r.width < 44 || r.height < 44) small.push(`${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      const tiny = new Map();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent.trim()) continue; const el = n.parentElement; if (!el || !vis(el) || el.closest('script,style,noscript,[aria-hidden="true"]')) continue;
        const fs = parseFloat(getComputedStyle(el).fontSize); if (fs < 13.99) { const k = `${fs.toFixed(0)}px ${name(el)}`; tiny.set(k, (tiny.get(k) ?? 0) + 1); }
      }
      const wide = document.documentElement.scrollWidth > w + 1 ? [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > w + 1).slice(0, 5).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 70)} pos=${getComputedStyle(e).position} right=${Math.round(e.getBoundingClientRect().right)}`) : [];
      return { scrollWidth: document.documentElement.scrollWidth, small, tiny: [...tiny.keys()], wide };
    }, w);
    if (shots) { await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } window.scrollTo(0, 0); }); await page.screenshot({ path: `${out}/${slug(p)}-${w}.png`, fullPage: true }); }
    results.push({ wide: r.wide, page: p, landed: url, width: w, overflow: r.scrollWidth > w + 1, scrollWidth: r.scrollWidth, smallTargets: r.small.length, smallTargetSamples: r.small.slice(0, 60), tinyText: r.tiny.length, tinyTextSamples: r.tiny.slice(0, 60) });
  }
  for (const p of PUBLIC) for (const w of WIDTHS) await audit(p, w);
  await page.goto(base + '/auth'); await page.waitForFunction(() => { const f = document.querySelector('form'); return !!f && Object.keys(f).some((k) => k.startsWith('__reactProps$')); }); await page.getByLabel('Email').fill(email); await page.getByLabel('Password').fill(password); await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/auth'), { timeout: 30000 }).catch(() => undefined);
  const age = page.getByRole('button', { name: 'I am 18 or older' }); if (await age.isVisible().catch(() => false)) await age.click();
  for (const p of AUTHED) for (const w of WIDTHS) await audit(p, w);
} finally {
  await b.close();
  await admin.auth.admin.deleteUser(uid).catch(() => undefined);
}
writeFileSync(`${out}/audit.json`, JSON.stringify(results, null, 1));
const bad = results.filter((r) => r.overflow || r.smallTargets || r.tinyText);
console.log(`pages x widths: ${results.length}; sideways scroll: ${results.filter((r) => r.overflow).length}; with small tap targets: ${results.filter((r) => r.smallTargets).length}; with tiny text: ${results.filter((r) => r.tinyText).length}`);
for (const r of results.filter((r) => r.overflow)) console.log('OVERFLOW', r.page, r.width, r.scrollWidth, JSON.stringify(r.wide));
const redirected = [...new Set(results.filter((r) => r.landed !== r.page).map((r) => `${r.page}->${r.landed}`))]; console.log('redirected:', redirected.join(' ') || 'none');
