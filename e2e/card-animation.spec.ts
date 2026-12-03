import './env';
import { test, expect, type Page } from '@playwright/test';

// Card pick / discard animation on the practice table. The animation is cosmetic; what must always be true is the FINAL state:
// the hand, the open deck and the opponent's card count are right once the flight is over, and nothing stays hidden.
const URL = '/table?players=2&entry=100&speed=30&mode=1';
const hand = (page: Page) => page.locator('[data-card]');
const flights = (page: Page) => page.getByTestId('card-flight');
const openTop = (page: Page) => page.locator('[data-flight="open-deck"]');

async function openTable(page: Page) {
  await page.addInitScript(() => localStorage.setItem('jsk-skip-deal-animation', '1'));
  await page.goto(URL);
  await expect(hand(page)).toHaveCount(13, { timeout: 30_000 });
  await page.waitForTimeout(1800); // the table's own short deal delay
}
async function allVisible(page: Page, selector: string) {
  const states = await page.locator(selector).evaluateAll((els) => els.map((e) => getComputedStyle(e).visibility));
  expect(states.length).toBeGreaterThan(0);
  expect(states.every((s) => s === 'visible')).toBe(true);
}

test('my pick from the closed deck and my discard: the card flies, then the hand and the open deck are exactly right', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone held upright turns the table with CSS and switches the flying cards off on purpose (the reload and reduced-motion tests below still run)');
  await openTable(page);
  const topBefore = await openTop(page).getAttribute('data-top-id');

  // PICK: a card flies from the closed deck; afterwards I hold 14 visible cards.
  await page.getByRole('button', { name: /CLOSED DECK/ }).click();
  await expect(flights(page).first()).toBeAttached({ timeout: 1500 });
  await expect(flights(page)).toHaveCount(0, { timeout: 3000 });
  await expect(hand(page)).toHaveCount(14);
  await allVisible(page, '[data-card]');
  expect(await openTop(page).getAttribute('data-top-id')).toBe(topBefore); // the open deck is untouched by a closed-deck pick

  // DISCARD: pick a card in my hand, discard it; it flies to the open deck.
  const target = hand(page).nth(3);
  const id = await target.getAttribute('data-card');
  await target.click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(flights(page).first()).toBeAttached({ timeout: 1500 });
  await expect(flights(page)).toHaveCount(0, { timeout: 3000 });
  await expect(hand(page)).toHaveCount(13);
  await expect(page.locator(`[data-card="${id}"]`)).toHaveCount(0);
  expect(await openTop(page).getAttribute('data-top-id')).toBe(id); // the open deck now shows exactly the card I threw
  await allVisible(page, '[data-flight="open-deck"] > *');
  await allVisible(page, '[data-card]');

  // OPPONENT: the computer plays its turn; afterwards it still holds 13, the open deck shows a card, nothing is left hidden or flying.
  // The computer sometimes ends the practice game on its first turn (it drops a weak hand, or declares). The table then shows the result and goes back to the lobby
  // by itself (table.tsx: leave when the match is over), so there is no opponent move left to look at. That is the game working, not a failure: note it and stop.
  let ended = false;
  await expect.poll(async () => {
    if (new globalThis.URL(page.url()).pathname === '/' || (await page.getByText('Match complete').count()) > 0) { ended = true; return 'ended'; }
    const top = await openTop(page).getAttribute('data-top-id', { timeout: 500 }).catch(() => null);
    return top !== null && top !== id ? 'moved' : 'waiting';
  }, { timeout: 25_000 }).not.toBe('waiting');
  if (ended) { test.info().annotations.push({ type: 'note', description: 'the computer ended the game on its first turn: nothing left to animate in this run' }); return; }
  await expect(flights(page)).toHaveCount(0, { timeout: 4000 });
  await expect(page.getByTestId('opponent-seat')).toContainText('13 cards');
  await allVisible(page, '[data-flight="open-deck"] > *');
});

test.describe('prefers-reduced-motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('no flying card at all, but the final hand and open deck are the same', async ({ page }) => {
    await openTable(page);
    await page.getByRole('button', { name: /CLOSED DECK/ }).click();
    await page.waitForTimeout(700);
    await expect(flights(page)).toHaveCount(0); // no flight, only a fade
    await expect(hand(page)).toHaveCount(14);
    await allVisible(page, '[data-card]');
    const target = hand(page).nth(2);
    const id = await target.getAttribute('data-card');
    await target.click();
    await page.getByRole('button', { name: 'Discard' }).click();
    await page.waitForTimeout(700);
    await expect(flights(page)).toHaveCount(0);
    await expect(hand(page)).toHaveCount(13);
    expect(await openTop(page).getAttribute('data-top-id')).toBe(id);
    await allVisible(page, '[data-flight="open-deck"] > *');
  });
});

test('a reload does not replay old animations', async ({ page }) => {
  await openTable(page);
  await page.getByRole('button', { name: /CLOSED DECK/ }).click();
  await expect(flights(page)).toHaveCount(0, { timeout: 3000 });
  await page.reload();
  await expect(hand(page)).toHaveCount(13, { timeout: 30_000 });
  await page.waitForTimeout(800);
  await expect(flights(page)).toHaveCount(0);
});
