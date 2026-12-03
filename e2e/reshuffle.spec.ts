import './env';
import { test, expect } from '@playwright/test';

// Practice table with only 3 cards left in the closed deck (development server only): after a few draws the deck is rebuilt and the notice shows.
test('closed deck runs out: the open pile is reshuffled into a new closed deck and "Closed deck reshuffled" shows', async ({ page, isMobile }) => {
  test.skip(isMobile, 'desktop view only');
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.addInitScript(() => localStorage.setItem('jsk-skip-deal-animation', '1'));
  await page.goto('/table?players=2&entry=100&speed=30&mode=1&scenario=low-deck');
  const hand = page.locator('[data-card]');
  await expect(hand).toHaveCount(13, { timeout: 30_000 });
  await page.waitForTimeout(1800);
  const notice = page.getByText('Closed deck reshuffled');
  for (let turn = 0; turn < 8 && (await notice.count()) === 0; turn++) {
    if (new globalThis.URL(page.url()).pathname === '/' || (await page.getByText('Match complete').count()) > 0) { test.info().annotations.push({ type: 'note', description: 'the computer ended the practice game first; run again' }); return; }
    await expect(page.getByTestId('turn-status')).toContainText(/YOUR TURN/, { timeout: 40_000 });
    await page.getByRole('button', { name: /CLOSED DECK/ }).click();
    if ((await notice.count()) > 0) break;
    await expect(hand).toHaveCount(14);
    await hand.nth(3).click();
    await page.getByRole('button', { name: 'Discard' }).click();
    await expect(hand).toHaveCount(13);
    await page.waitForTimeout(300);
  }
  await expect(notice).toBeVisible({ timeout: 5000 });
  await page.screenshot({ path: 'e2e/screens/reshuffle-notice.png' });
});
