import './env';
import { test, expect, type Locator } from '@playwright/test';

// 6-player practice table: opponents sit around the table edge and never overlap the centre (wild joker / decks), each other, my panel or my hand.
// Public page, no sign-in, nothing secret on screen. Screenshots go to e2e/screens/.
const SIZES = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1366x768', width: 1366, height: 768 },
  { name: '844x390-mobile-landscape', width: 844, height: 390 },
];
type Rect = { x: number; y: number; width: number; height: number };
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const box = async (l: Locator): Promise<Rect> => {
  const b = await l.boundingBox();
  if (!b) throw new Error('element has no box');
  return b;
};

for (const size of SIZES) {
  test(`6-player table at ${size.name}: every seat is outside the oval and overlaps nothing`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto('/table?players=6&entry=100&speed=30&mode=1');
    const seats = page.getByTestId('opponent-seat');
    await expect(seats).toHaveCount(5, { timeout: 30_000 });
    await expect(page.getByTestId('center-area')).toBeVisible();
    await expect(page.getByTestId('hand')).toBeVisible();
    await page.waitForTimeout(5000); // let the deal animation finish
    await page.screenshot({ path: `e2e/screens/table-6p-${size.name}.png` });

    const center = await box(page.getByTestId('center-area'));
    const hud = await box(page.getByTestId('my-hud'));
    const hand = await box(page.getByTestId('hand'));
    const header = await box(page.getByTestId('table-header'));
    const oval = await box(page.getByTestId('table-oval'));
    // The felt is an ellipse inscribed in the oval element. A point is on the felt when it is inside that ellipse.
    const onFelt = (x: number, y: number) => ((x - (oval.x + oval.width / 2)) / (oval.width / 2)) ** 2 + ((y - (oval.y + oval.height / 2)) / (oval.height / 2)) ** 2 < 1;
    const touchesFelt = (r: Rect) => { for (let i = 0; i <= 20; i++) for (let j = 0; j <= 10; j++) if (onFelt(r.x + (r.width * i) / 20, r.y + (r.height * j) / 10)) return true; return false; };
    const rects: Rect[] = [];
    for (let i = 0; i < 5; i++) rects.push(await box(seats.nth(i)));
    rects.forEach((r, i) => {
      expect(r.x, `seat ${i} inside the screen (left)`).toBeGreaterThanOrEqual(0);
      expect(r.y, `seat ${i} inside the screen (top)`).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width, `seat ${i} inside the screen (right)`).toBeLessThanOrEqual(size.width);
      expect(touchesFelt(r), `seat ${i} touches the oval felt or rim`).toBe(false);
      expect(overlap(r, header), `seat ${i} overlaps the header`).toBe(false);
      expect(overlap(r, center), `seat ${i} overlaps the centre`).toBe(false);
      expect(overlap(r, hud), `seat ${i} overlaps my panel`).toBe(false);
      expect(overlap(r, hand), `seat ${i} overlaps my hand`).toBe(false);
      for (let j = i + 1; j < rects.length; j++) expect(overlap(r, rects[j]!), `seat ${i} overlaps seat ${j}`).toBe(false);
    });
    // The oval is big (reported per size), clear of the header, my panel and the four buttons (my hand is drawn over its lower edge, as before).
    const ovalPercent = Math.round((oval.width / size.width) * 1000) / 10;
    console.log(`[oval] ${size.name}: ${ovalPercent}% of the viewport width (${Math.round(oval.width)} x ${Math.round(oval.height)} px)`);
    expect(ovalPercent, 'the oval should be at least 70% of the screen width').toBeGreaterThanOrEqual(70);
    expect(overlap(oval, header), 'the oval overlaps the header').toBe(false);
    expect(overlap(oval, hud), 'the oval overlaps my panel').toBe(false);
    for (const name of ['Sort', 'Group', 'Drop', 'Declare']) expect(overlap(oval, await box(page.getByRole('button', { name, exact: true }))), `the oval overlaps the ${name} button`).toBe(false);
    // The centre cards are bigger than my hand cards, but by no more than 1.25 times.
    const handCard = await box(page.locator('[data-card]').first());
    const deck = await box(page.locator('[data-flight="closed-deck"]'));
    const ratio = deck.width / handCard.width;
    console.log(`[center] ${size.name}: centre cards are ${ratio.toFixed(3)}x the hand cards`);
    expect(ratio).toBeGreaterThan(1.0);
    expect(ratio).toBeLessThanOrEqual(1.25);
    // The centre (wild joker and both decks) stays on the felt.
    for (const [x, y] of [[center.x, center.y], [center.x + center.width, center.y], [center.x, center.y + center.height], [center.x + center.width, center.y + center.height]] as const) {
      expect(onFelt(x, y), `centre corner ${Math.round(x)},${Math.round(y)} is off the felt`).toBe(true);
    }
    // The full name is available on hover for every seat.
    for (let i = 0; i < 5; i++) expect(await seats.nth(i).getAttribute('title')).toBeTruthy();
    // My panel (bottom centre) does not overlap the centre, the hand or the four buttons.
    expect(overlap(hud, center), 'my panel overlaps the centre').toBe(false);
    for (const name of ['Sort', 'Group', 'Drop', 'Declare']) {
      const button = await box(page.getByRole('button', { name, exact: true }));
      expect(overlap(hud, button), `my panel overlaps the ${name} button`).toBe(false);
    }
    expect(overlap(hud, hand), 'my panel overlaps my hand').toBe(false);
    expect(hud.x + hud.width / 2, 'my panel is centred').toBeGreaterThan(size.width / 2 - 5);
    expect(hud.x + hud.width / 2).toBeLessThan(size.width / 2 + 5);
  });
}
