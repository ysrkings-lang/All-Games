import './env';
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';

// Home page game cards: on every row the four "Play now" buttons line up exactly, the cards are equally tall, and the pictures share one box.
// Saves test-results/design/cards-<width>.png. Signed out, no database needed.
const WIDTHS = [360, 768, 1024, 1366];
const IDS = ['rummy', 'aviator', 'roulette', 'teenpatti'];

test.beforeEach(({}, info) => { test.skip(info.project.name !== 'chromium', 'layout is measured once, at fixed widths'); });

for (const width of WIDTHS) {
  test(`game cards line up at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });
    const section = page.locator('#games');
    await section.scrollIntoViewIfNeeded();
    for (const id of IDS) await expect(page.getByTestId(`hub-game-${id}`)).toBeVisible({ timeout: 30_000 });
    // the pictures load lazily: wait until all four are in
    await expect.poll(async () => page.locator('[data-testid^="hub-game-"] img').evaluateAll((els) => els.every((e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0)), { timeout: 20_000 }).toBe(true);

    const m = await page.evaluate((ids) => ids.map((id) => {
      const card = document.querySelector(`[data-testid="hub-game-${id}"]`) as HTMLElement;
      const act = card.querySelector('[data-testid="game-action"] > *') as HTMLElement;
      const img = card.querySelector('img') as HTMLElement; const box = img.parentElement as HTMLElement;
      const c = card.getBoundingClientRect(), a = act.getBoundingClientRect(), b = box.getBoundingClientRect();
      const tag = card.querySelector('[data-testid="game-tagline"]') as HTMLElement; const lh = parseFloat(getComputedStyle(tag).lineHeight);
      return { id, cardTop: Math.round(c.top), cardH: Math.round(c.height), cardW: Math.round(c.width), btnTop: Math.round(a.top), btnBottom: Math.round(a.bottom), btnW: Math.round(a.width), btnH: Math.round(a.height), imgW: Math.round(b.width), imgH: Math.round(b.height), tagH: Math.round(tag.getBoundingClientRect().height), twoLines: lh * 2 };
    }), IDS);

    // rows: cards that share the same top
    const rows = new Map<number, typeof m>();
    for (const x of m) { const key = [...rows.keys()].find((k) => Math.abs(k - x.cardTop) <= 2) ?? x.cardTop; rows.set(key, [...(rows.get(key) ?? []), x]); }
    expect(rows.size).toBe(width < 1024 ? 2 : 1);                      // 2 columns on phones and tablets, 4 on a wide screen
    for (const row of rows.values()) {
      expect(new Set(row.map((x) => x.btnTop)).size, `buttons top in a row @${width}: ${JSON.stringify(row.map((x) => x.btnTop))}`).toBe(1);
      expect(new Set(row.map((x) => x.btnBottom)).size, 'buttons bottom').toBe(1);
      expect(new Set(row.map((x) => x.cardH)).size, `card heights @${width}: ${JSON.stringify(row.map((x) => x.cardH))}`).toBe(1);
    }
    expect(new Set(m.map((x) => x.btnW)).size, `button widths ${JSON.stringify(m.map((x) => x.btnW))}`).toBe(1);   // same width on all four
    expect(new Set(m.map((x) => x.btnH)).size, 'button heights').toBe(1);                                          // same height on all four
    expect(new Set(m.map((x) => `${x.imgW}x${x.imgH}`)).size, `picture boxes ${JSON.stringify(m.map((x) => `${x.imgW}x${x.imgH}`))}`).toBe(1); // one box for all four pictures
    for (const x of m) expect(x.tagH).toBeGreaterThanOrEqual(Math.floor(x.twoLines));                              // the description always has room for two lines

    mkdirSync('test-results/design', { recursive: true });
    await section.screenshot({ path: `test-results/design/cards-${width}.png` });   // the whole Games section, buttons included
  });
}
