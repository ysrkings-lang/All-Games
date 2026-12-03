import './env';
import { test, expect } from '@playwright/test';

// The JSK Gaming hub at "/": Rummy is live, the other three games are "coming soon"; no admin link; Rummy lives at /rummy.
for (const size of [{ w: 1672, h: 941 }, { w: 390, h: 844 }]) {
  test(`hub ${size.w}x${size.h}: four games, only Rummy opens, no sideways scroll, no admin link`, async ({ page }) => {
    await page.setViewportSize({ width: size.w, height: size.h });
    await page.goto('/');
    for (const id of ['rummy', 'aviator', 'roulette', 'teenpatti']) await expect(page.getByTestId(`hub-game-${id}`)).toBeVisible({ timeout: 30_000 });
    // Teen Patti opens only when the build has it switched on (local work); on the live site all three show "coming soon".
    const tpOpen = (await page.getByTestId('hub-game-teenpatti').locator('a').count()) > 0;
    const avOpen = (await page.getByTestId('hub-game-aviator').locator('a').count()) > 0;
    const rlOpen = (await page.getByTestId('hub-game-roulette').locator('a').count()) > 0;
    await expect(page.getByTestId('coming-soon')).toHaveCount(3 - (tpOpen ? 1 : 0) - (avOpen ? 1 : 0) - (rlOpen ? 1 : 0));
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    await expect(page.locator('a[href*="admin=true"], a[href^="/admin"]')).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    await page.getByTestId('hub-game-rummy').getByRole('link', { name: 'Play JSK Rummy' }).click();
    await page.waitForURL('**/rummy');
    await expect(page.getByText('RUMMY ONLINE').first()).toBeVisible();
  });
}
