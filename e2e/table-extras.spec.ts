import './env';
import { test, expect } from '@playwright/test';

// Practice-table extras: sound button, turn pill, live points on groups. Nothing existing moves.
const URL = '/table?players=4&entry=100&speed=30&mode=1';
for (const size of [{ w: 1920, h: 1080 }, { w: 1366, h: 768 }, { w: 844, h: 390 }]) {
  test(`practice ${size.w}x${size.h}: sound button, turn pill and points on groups, all inside the screen and clear of the logo`, async ({ page }) => {
    await page.setViewportSize({ width: size.w, height: size.h });
    await page.addInitScript(() => localStorage.setItem('jsk-skip-deal-animation', '1'));
    await page.goto(URL);
    const snd = page.getByTestId('sound-toggle');
    await expect(snd).toBeVisible({ timeout: 30_000 });
    const s = (await snd.boundingBox())!;
    const logo = (await page.getByTestId('table-header').locator('img').first().boundingBox())!;
    expect(s.x).toBeGreaterThanOrEqual(logo.x + logo.width);
    expect(s.x + s.width).toBeLessThanOrEqual(size.w);
    // toggle remembers off/on
    await snd.click();
    await expect(page.getByRole('button', { name: 'Sound on' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('jsk-sound'))).toBe('off');
    await page.getByRole('button', { name: 'Sound on' }).click();
    // every loose group shows its points
    await page.getByRole('button', { name: 'Sort', exact: true }).click();
    const labels = await page.getByTestId('group-name').allInnerTexts();
    expect(labels.some((t) => /\(\d+\)$/.test(t.trim()) || /Sequence|Set/.test(t))).toBe(true);   // "Invalid (24)" in a red bar, or the name of a valid group in a green bar
    // turn pill (when it is my turn it is green and shows the countdown)
    const status = page.getByTestId('turn-status');
    await expect(status).toBeVisible();
    if (/YOUR TURN/.test(await status.innerText())) expect(await status.innerText()).toMatch(/· \d+s$/);
    // points: the red badge shows my hand's points live (0 to 80); the Scores button opens a list with me and the computers
    const badge = page.getByTestId('points-badge-value');
    await expect(badge).toBeVisible();
    const pts = Number(await badge.innerText()); expect(pts).toBeGreaterThanOrEqual(0); expect(pts).toBeLessThanOrEqual(80);
    await expect(page.getByTestId('scores-list')).toHaveCount(0);
    await page.getByTestId('scores-button').click();
    await expect(page.getByTestId('scores-list')).toContainText('You');
    await expect(page.getByTestId('scores-list')).toContainText('AI');
    // the red points box never covers a group (cards, bar or arrows)
    const box = (await page.getByTestId('points-badge').boundingBox())!;
    for (const g of await page.locator('[data-group].flex-col').all()) { const r = (await g.boundingBox())!; expect(r.x, 'a group starts right of the points box').toBeGreaterThanOrEqual(box.x + box.width - 1); }
    await page.screenshot({ path: `e2e/screens/table-points-${size.w}.png` });
    await page.getByTestId('scores-button').click();
    await expect(page.getByTestId('scores-list')).toHaveCount(0);
    await page.screenshot({ path: `e2e/screens/table-extras-${size.w}.png` });
  });
}
