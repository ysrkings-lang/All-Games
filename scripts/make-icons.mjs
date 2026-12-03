// Makes the PWA icons from the JSK logo (run once: node scripts/make-icons.mjs). Uses Chromium's canvas, no extra packages.
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
const logo = readFileSync('src/assets/hub/logo-small.webp').toString('base64');
const b = await chromium.launch(); const page = await b.newPage();
await page.setContent(`<img id="i" src="data:image/webp;base64,${logo}">`); await page.waitForFunction(() => document.getElementById('i').complete);
// scale = how much of the square the logo may fill (maskable icons keep the logo inside the central 60% safe zone)
for (const [file, size, scale] of [['icon-192.png', 192, 0.9], ['icon-512.png', 512, 0.9], ['icon-maskable-512.png', 512, 0.6], ['apple-touch-icon.png', 180, 0.84]]) {
  const url = await page.evaluate(([size, scale]) => {
    const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); const i = document.getElementById('i');
    const t = document.createElement('canvas'); t.width = i.naturalWidth; t.height = i.naturalHeight; const tg = t.getContext('2d'); tg.drawImage(i, 0, 0); const px = tg.getImageData(3, 3, 1, 1).data; g.fillStyle = `rgb(${px[0]},${px[1]},${px[2]})`; g.fillRect(0, 0, size, size);
    const r = Math.min((size * scale) / i.naturalWidth, (size * scale) / i.naturalHeight); const w = i.naturalWidth * r, h = i.naturalHeight * r; g.drawImage(i, (size - w) / 2, (size - h) / 2, w, h);
    return c.toDataURL('image/png');
  }, [size, scale]);
  writeFileSync(`public/icons/${file}`, Buffer.from(url.split(',')[1], 'base64')); console.log(file);
}
await b.close();
