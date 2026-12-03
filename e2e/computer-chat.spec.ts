import './env';
import { test, expect } from '@playwright/test';

// Computer chat on the practice table. The Chat button stays where it is on the online table: top left, right of the Lobby button.
const URL = '/table?players=4&entry=100&speed=30&mode=1';
for (const size of [{ w: 1920, h: 1080 }, { w: 1366, h: 768 }, { w: 844, h: 390 }]) {
  test(`practice table ${size.w}x${size.h}: the Chat button is at the top left, clear of the header, and a computer says hello with an AI tag`, async ({ page }) => {
    await page.setViewportSize({ width: size.w, height: size.h });
    await page.addInitScript(() => localStorage.setItem('jsk-skip-deal-animation', '1'));
    await page.goto(URL);
    const chat = page.getByRole('button', { name: 'Open chat' });
    await expect(chat).toBeVisible({ timeout: 30_000 });
    const c = (await chat.boundingBox())!;
    const lobby = (await page.getByRole('button', { name: /Lobby/ }).boundingBox())!;
    const logo = (await page.getByTestId('table-header').locator('img').first().boundingBox())!;
    // Same place as on the online table (left: 14% of the width, top: 2% of the height), next to the Lobby button, never on top of anything in the header.
    expect(c.x / size.w).toBeGreaterThan(0.12); expect(c.x / size.w).toBeLessThan(0.17);
    expect(c.y / size.h).toBeLessThan(0.1);
    expect(c.x).toBeGreaterThanOrEqual(lobby.x + lobby.width);
    expect(c.x + c.width).toBeLessThanOrEqual(logo.x);
    // A computer welcomes the table (a few seconds after the deal), shown with an AI tag, and the unread count appears on the button.
    await expect(chat).toContainText(/\(\d+\)/, { timeout: 20_000 });
    await chat.click();
    const line = page.locator('[data-kind="ai"]').first();
    await expect(line).toBeVisible();
    await expect(line.getByTestId('chat-ai-tag')).toHaveText('AI');
    await expect(line).not.toContainText('You:');
    await page.screenshot({ path: `e2e/screens/computer-chat-${size.w}x${size.h}.png` });
    // The player can still write; the message shows as "You".
    await page.getByLabel('Chat message').fill('Hello from me');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.locator('[data-kind="person"]').filter({ hasText: 'Hello from me' })).toContainText('You:');
  });
}
