import './env';
import { test, expect, type Page } from '@playwright/test';

// A computer player declares a valid hand (rigged start, development server only). Then: I see its grouped cards, there is no Declare button,
// I can still Sort and Group, "Submit cards" ends the show, and the result screen shows every hand. Doing nothing for 30 s ends it too.
const URL = '/table?players=2&entry=100&speed=30&mode=1&scenario=ai-declares';
const panel = (page: Page) => page.getByTestId('show-panel');

async function openAndWaitForDeclare(page: Page) {
  await page.addInitScript(() => localStorage.setItem('jsk-skip-deal-animation', '1'));
  await page.goto(URL);
  await expect(page.locator('[data-card]')).toHaveCount(13, { timeout: 30_000 });
  await expect(panel(page)).toBeVisible({ timeout: 40_000 }); // the computer thinks for a few seconds, draws, then declares
}

test('AI declares: I see its cards, can still arrange, submit, and the result screen appears', async ({ page }) => {
  await openAndWaitForDeclare(page);
  await expect(panel(page)).toContainText('declared');
  await expect(panel(page)).toContainText('declared!');
  await expect(page.getByTestId('show-text')).toContainText('Arrange your cards into sequences and sets to lower your points');
  // The live number: what my hand costs as it is arranged right now. Arranging can only lower it.
  const live = async () => Number(await page.getByTestId('live-points').innerText());
  const first = await live();
  expect(first).toBeGreaterThanOrEqual(0); expect(first).toBeLessThanOrEqual(80);
  await page.screenshot({ path: 'e2e/screens/declare-show-panel.png' });
  // The declarer's hand is shown in groups with labels.
  const groups = panel(page).getByTestId('shown-group');
  expect(await groups.count()).toBeGreaterThanOrEqual(3);
  const kinds = await groups.evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
  expect(kinds).toContain('pure');
  expect(kinds).not.toContain('invalid');
  // No Declare button during the show, and nothing to approve or reject.
  await expect(page.getByRole('button', { name: 'Declare', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /approve|reject/i })).toHaveCount(0);
  // I can still arrange my own cards.
  await expect(page.getByRole('button', { name: 'Sort', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Group', exact: true })).toBeEnabled();
  await expect(page.getByTestId('hand')).toHaveAttribute('data-locked', 'false');
  await page.getByRole('button', { name: 'Sort', exact: true }).click();
  await expect(page.locator('[data-card]')).toHaveCount(13);
  await page.getByRole('button', { name: 'Group', exact: true }).click(); // the automatic grouping
  const afterGroup = await live();
  expect(afterGroup).toBeLessThanOrEqual(first);
  expect(afterGroup).toBeLessThanOrEqual(80);
  // Submit: the show ends at once (the computer already showed) and the result screen shows both hands.
  const beforeSubmit = await live();
  await panel(page).getByRole('button', { name: 'Submit cards' }).click();
  await expect(page.getByTestId('shown-hands')).toBeVisible({ timeout: 5000 });
  await expect(page.getByTestId('shown-hand')).toHaveCount(2);
  // The number I saw while arranging is exactly the score I get.
  await expect(page.getByTestId('shown-hand').filter({ hasText: 'You' }).getByTestId('shown-points')).toHaveText(`${beforeSubmit} pts`);
  await expect(page.locator('[data-winner="true"]')).toHaveCount(1);
  await expect(page.locator('[data-winner="true"]')).not.toContainText('You');
  await page.screenshot({ path: 'e2e/screens/declare-result.png' });
  await expect(page.getByTestId('shown-hands').getByTestId('shown-group').first()).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});

test('AI declares and I do nothing: after 30 seconds my current grouping is submitted and the result screen appears', async ({ page }) => {
  test.setTimeout(90_000);
  await openAndWaitForDeclare(page);
  await expect(page.getByTestId('shown-hands')).toHaveCount(1); // only the declarer's panel so far
  await expect(page.getByTestId('shown-hands')).toBeVisible({ timeout: 45_000 }); // still the panel...
  await expect(page.getByTestId('shown-hand')).toHaveCount(2, { timeout: 45_000 }); // ...until time is up: the result lists both hands
  await expect(page.locator('[data-winner="true"]')).toHaveCount(1);
});
