// Makes smaller webp copies of the hub art for phones (run once: node scripts/make-images.mjs). Uses Chromium's canvas, no extra packages.
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync, statSync } from 'node:fs';

const JOBS = [
  ['src/assets/hub/logo-big.webp', 'src/assets/hub/logo-big-sm.webp', 640],
  ['src/assets/hub/tile-rummy.webp', 'src/assets/hub/tile-rummy-sm.webp', 480],
  ['src/assets/hub/tile-aviator.webp', 'src/assets/hub/tile-aviator-sm.webp', 480],
  ['src/assets/hub/tile-roulette.webp', 'src/assets/hub/tile-roulette-sm.webp', 480],
  ['src/assets/hub/tile-teenpatti.webp', 'src/assets/hub/tile-teenpatti-sm.webp', 480],
];
const b = await chromium.launch(); const page = await b.newPage();
for (const [src, out, width] of JOBS) {
  const data = readFileSync(src).toString('base64');
  await page.setContent(`<img id="i" src="data:image/webp;base64,${data}">`);
  await page.waitForFunction(() => document.getElementById('i').complete);
  const url = await page.evaluate(async (width) => {
    const i = document.getElementById('i'); const h = Math.round((i.naturalHeight * width) / i.naturalWidth);
    const c = document.createElement('canvas'); c.width = width; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.clearRect(0, 0, width, h); g.drawImage(i, 0, 0, width, h);
    return { data: c.toDataURL('image/webp', 0.8), w: width, h };
  }, width);
  writeFileSync(out, Buffer.from(url.data.split(',')[1], 'base64'));
  console.log(out, `${url.w}x${url.h}`, `${Math.round(statSync(src).size / 1024)}KB -> ${Math.round(statSync(out).size / 1024)}KB`);
}
await b.close();
