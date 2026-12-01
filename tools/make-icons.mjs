// Draws the app icons (prism on a dark stage) with a canvas in headless Chromium.
// Output: src/pwa/icons/*.png
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'src', 'pwa', 'icons');
mkdirSync(outDir, { recursive: true });

const ICONS = [
  { file: 'apple-touch-icon.png', size: 180, prism: 0.46 },
  { file: 'icon-192.png', size: 192, prism: 0.46 },
  { file: 'icon-512.png', size: 512, prism: 0.46 },
  { file: 'icon-maskable-512.png', size: 512, prism: 0.36 }, // stays inside the maskable safe zone
  { file: 'favicon-64.png', size: 64, prism: 0.56 },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const ic of ICONS) {
  const dataUrl = await page.evaluate(({ size, prism }) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const bg = g.createRadialGradient(size * 0.5, size * 0.42, 0, size * 0.5, size * 0.5, size * 0.75);
    bg.addColorStop(0, '#22212d');
    bg.addColorStop(1, '#0c0d11');
    g.fillStyle = bg;
    g.fillRect(0, 0, size, size);
    const side = size * prism, r = side * 0.24;
    g.save();
    g.translate(size / 2, size / 2);
    g.rotate(Math.PI / 4);
    // warm glow under the prism
    g.shadowColor = 'rgba(255, 186, 120, 0.55)';
    g.shadowBlur = size * 0.09;
    const cg = g.createConicGradient((200 * Math.PI) / 180 - Math.PI / 4, 0, 0);
    ['#ff5f7e', '#ffae4f', '#f6e45c', '#5ef0a0', '#47c6ff', '#9a7cff', '#ff5f7e'].forEach((col, i, a) => cg.addColorStop(i / (a.length - 1), col));
    g.fillStyle = cg;
    g.beginPath();
    g.roundRect(-side / 2, -side / 2, side, side, r);
    g.fill();
    g.shadowBlur = 0;
    // glass highlight
    const hl = g.createLinearGradient(-side / 2, -side / 2, side / 2, side / 2);
    hl.addColorStop(0, 'rgba(255,255,255,0.38)');
    hl.addColorStop(0.45, 'rgba(255,255,255,0.0)');
    g.fillStyle = hl;
    g.beginPath();
    g.roundRect(-side / 2, -side / 2, side, side, r);
    g.fill();
    g.restore();
    return c.toDataURL('image/png');
  }, ic);
  writeFileSync(join(outDir, ic.file), Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log('icon', ic.file);
}
await browser.close();
