// Screenshots of pages at given widths: node scripts/shots.mjs <outDir> <widths comma> <path> [path...]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const [out, widths, ...paths] = process.argv.slice(2);
const base = process.env.BASE_URL ?? 'http://localhost:8080';
mkdirSync(out, { recursive: true });
const b = await chromium.launch();
for (const w of widths.split(',').map(Number)) {
  const ctx = await b.newContext({ viewport: { width: w, height: w < 700 ? 800 : 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  for (const p of paths) {
    await page.goto(base + p, { waitUntil: 'networkidle' }).catch(() => undefined);
    await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); });
    await page.waitForTimeout(500);
    const name = (p === '/' ? 'home' : p.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')) + `-${w}.png`;
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    await page.screenshot({ path: `${out}/${name}`, fullPage: true });
    console.log(name, 'scrollWidth', sw, sw > w + 1 ? 'OVERFLOW' : 'ok');
  }
  await ctx.close();
}
await b.close();
