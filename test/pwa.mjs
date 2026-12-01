// Serves dist/pwa on localhost and checks that it installs like an app:
// valid manifest and icons, service worker in control, app opens with the network cut.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'pwa');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = createServer((req, res) => {
  let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  let f = join(root, p);
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
  if (!f.startsWith(root) || !existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://localhost:' + server.address().port + '/';

let failed = 0;
const check = (name, ok, info) => { if (!ok) failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? ' - ' + info : '')); };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base);
await page.waitForFunction(() => window.__teinte && window.__teinte.lut.data, null, { timeout: 15000 });

const man = await page.evaluate(async () => {
  const href = document.querySelector('link[rel="manifest"]').href;
  const m = await (await fetch(href)).json();
  const sizes = [];
  for (const ic of m.icons) {
    const img = new Image();
    img.src = new URL(ic.src, href).href;
    await img.decode();
    sizes.push(img.naturalWidth + 'x' + img.naturalHeight + '=' + ic.sizes);
  }
  const touch = new Image();
  touch.src = document.querySelector('link[rel="apple-touch-icon"]').href;
  await touch.decode();
  return { m, sizes, touch: touch.naturalWidth };
});
check('manifest', man.m.display === 'standalone' && man.m.short_name === 'Teinte' && man.m.start_url === './', JSON.stringify({ display: man.m.display, short: man.m.short_name }));
check('icons match their declared sizes', man.sizes.every((s) => { const [a, b] = s.split('='); return a === b; }) && man.touch === 180, man.sizes.join(' '));

await page.evaluate(() => navigator.serviceWorker.ready);
await page.reload();
await page.waitForFunction(() => window.__teinte && window.__teinte.lut.data, null, { timeout: 15000 });
const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
check('service worker controls the app', controlled);

await ctx.setOffline(true);
await page.reload();
await page.waitForFunction(() => window.__teinte && window.__teinte.lut.data, null, { timeout: 15000 });
const offlineOk = await page.evaluate(() => window.__teinte.view().kind);
check('app opens offline', !!offlineOk, offlineOk);
await ctx.setOffline(false);
check('no page errors', errors.length === 0, errors.join(' | '));

await browser.close();
server.close();
console.log(failed ? `${failed} check(s) failed` : 'pwa checks passed');
process.exit(failed ? 1 : 0);
