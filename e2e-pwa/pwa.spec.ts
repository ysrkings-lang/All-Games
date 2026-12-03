import '../e2e/env';
import { test, expect, devices } from '@playwright/test';

// Runs against the PRODUCTION build (the service worker is off in dev): npx playwright test -c playwright.pwa.config.ts
// Checks the real browser behaviour: manifest, registration, offline page, and that nothing private is ever cached.

test('manifest is linked and valid, the worker registers, and the cache holds static files only', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const href = await page.locator('link[rel="manifest"]').first().getAttribute('href');
  expect(href).toBe('/manifest.webmanifest');
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.short_name).toBe('JSK Gaming'); expect(manifest.display).toBe('standalone');
  for (const i of manifest.icons) expect((await page.request.get(i.src)).status(), i.src).toBe(200);
  expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#0a1230');
  expect(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')).toContain('apple-touch-icon');

  const sw = await page.request.get('/sw.js?v=probe');
  expect(sw.status()).toBe(200); expect(sw.headers()['content-type']).toContain('javascript');

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload({ waitUntil: 'networkidle' });
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  // visit a few pages that call the server, then look inside every cache
  for (const p of ['/', '/faq', '/terms']) await page.goto(p, { waitUntil: 'networkidle' });
  const cached = await page.evaluate(async () => { const out: string[] = []; for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) out.push(new URL(r.url).pathname + new URL(r.url).search); } return out; });
  expect(cached.length).toBeGreaterThan(0);
  expect(cached.some((u) => u.startsWith('/assets/'))).toBe(true);
  expect(cached.filter((u) => u.includes('_serverFn') || u.startsWith('/api') || u.includes('supabase'))).toEqual([]);
  expect(cached.filter((u) => !/^\/(assets|icons)\/|^\/(offline\.html|manifest\.webmanifest|favicon\.png)/.test(u))).toEqual([]);
});

test('with no connection a page shows "You\'re offline – connect to play"; back online it loads again', async ({ page, context }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(async () => !!(await caches.match('/offline.html')) && !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.goto('/faq').catch(() => undefined);
  await expect(page.getByText("You're offline – connect to play")).toBeVisible({ timeout: 15_000 });
  await context.setOffline(false);
  await page.goto('/faq', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('faq-page')).toBeVisible({ timeout: 20_000 });
});

test('a newer version shows "Update available – tap to reload", and tapping reloads onto it', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('update-available')).toHaveCount(0);
  // a different worker URL for the same scope is exactly what a new deploy looks like
  await page.evaluate(() => navigator.serviceWorker.register('/sw.js?v=a-newer-build', { scope: '/' }));
  const prompt = page.getByTestId('update-available');
  await expect(prompt).toBeVisible({ timeout: 20_000 });
  await expect(prompt).toHaveText('Update available – tap to reload');
  await Promise.all([page.waitForEvent('load'), prompt.click()]);
  await expect(page.getByTestId('update-available')).toHaveCount(0);
});

test.describe('iPhone Safari: install steps', () => {
  const iphone = devices['iPhone 13'];
  test.use({ userAgent: iphone.userAgent, viewport: iphone.viewport, deviceScaleFactor: iphone.deviceScaleFactor, isMobile: true, hasTouch: true });
  test('shows Install app, then Share → Add to Home Screen', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('install-app').click();
    await expect(page.getByTestId('ios-steps')).toContainText('Share');
    await expect(page.getByTestId('ios-steps')).toContainText('Add to Home Screen');
  });
});
