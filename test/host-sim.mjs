// Runs the artifact build inside a simulated claude.ai host (window.claude.use) to exercise
// the zip export through `downloads` and the describe-a-look box through `sample`,
// then the standalone build with the CPU fallback renderer forced (#cpu).
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync, cpSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, dirname, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const E = require('../src/engine.js');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'teinte-host-'));
let failed = 0;
const check = (name, ok, info) => { if (!ok) failed++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? ' - ' + info : '')); };

const fakeHost = `<script>
window.__calls = [];
window.claude = { use(name) {
  if (name === 'downloads') return Promise.resolve({ save: async (req) => {
    const buf = await req.data.arrayBuffer();
    window.__saved = { filename: req.filename, bytes: Array.from(new Uint8Array(buf)) };
    return { status: 'saved' };
  } });
  if (name === 'sample') {
    const fn = async () => ({ text: '' });
    fn.json = async (prompt, opts) => {
      window.__calls.push({ prompt, opts });
      return { name: 'Riviera 1972', temperature: 0.4, contrast: 0.2, blacks: 0.25,
        shadowsColor: { hue: 195, amount: 0.35 }, highlightsColor: { hue: 38, amount: 0.4 },
        colors: { blue: { hue: -0.3, sat: 0.2 } } };
    };
    return Promise.resolve(fn);
  }
  return Promise.resolve(null);
} };
</script>`;
const page1 = `<!doctype html><html><head><meta charset="utf8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body>${fakeHost}${readFileSync(join(root, 'dist', 'teinte-artifact.html'), 'utf8')}</body></html>`;
writeFileSync(join(dir, 'host.html'), page1);
cpSync(join(root, 'dist', 'samples'), join(dir, 'samples'), { recursive: true }); // published beside the page, like the artifact's files
// serve over http like the real host (file:// pages treat every image as cross-origin)
const server = createServer((req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  const f = join(dir, p);
  if (!f.startsWith(dir) || !existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': { '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg' }[extname(f)] || 'application/octet-stream' });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const hostUrl = 'http://127.0.0.1:' + server.address().port + '/host.html';

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const errors = [];
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
await page.goto(hostUrl);
await page.waitForFunction(() => window.__teinte && window.__teinte.lut.data && window.__teinte.src.kind, null, { timeout: 15000 });
const srcKind = await page.evaluate(() => window.__teinte.src.kind + '/' + window.__teinte.src.encoding);
check('artifact build loads its sample photo from the published file', srcKind === 'sample/applelog', srcKind);
await page.click('#welcomeGo');

// describe-a-look
await page.waitForSelector('#aiForm:not([hidden])', { timeout: 5000 });
check('describe box appears when Claude is available', true);
await page.fill('#aiInput', 'été 70 sur la Riviera');
await page.click('#aiGo');
await page.waitForFunction(() => window.__teinte.S.name === 'Riviera 1972', null, { timeout: 5000 });
await page.waitForTimeout(700);
const ai = await page.evaluate(() => ({ p: window.__teinte.S.params, calls: window.__calls }));
check('described look applied', Math.abs(ai.p.temperature - 0.4) < 1e-9 && Math.abs(ai.p.blacks - 0.25) < 1e-9, 'temperature ' + ai.p.temperature);
check('prompt carries the description and asks for JSON', ai.calls.length === 1 && ai.calls[0].prompt.includes('été 70 sur la Riviera') && /ONLY one JSON object/.test(ai.calls[0].prompt) && ai.calls[0].opts.modelTier === 'quick');

// zip export through the host
await page.click('#tab-export');
await page.click('#btnExport');
await page.waitForFunction(() => window.__saved, null, { timeout: 15000 });
const saved = await page.evaluate(() => window.__saved);
check('host save receives a .zip', saved.filename === 'Riviera_1972_AppleLog_33.zip', saved.filename);
const zipPath = join(dir, 'look.zip');
writeFileSync(zipPath, Buffer.from(saved.bytes));
const cubeText = execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; n=z.namelist(); assert n==["Riviera_1972_AppleLog_33.cube"], n; sys.stdout.write(z.read(n[0]).decode())', zipPath]).toString();
const parsed = E.parseCube(cubeText);
const ref = E.buildLut(ai.p, 'applelog', 33);
let maxDiff = 0;
for (let i = 0; i < ref.length; i++) maxDiff = Math.max(maxDiff, Math.abs(ref[i] - parsed.data[i]));
check('zipped .cube matches the engine', parsed.N === 33 && maxDiff < 1e-6, 'maxDiff ' + maxDiff.toExponential(2));
check('no errors in simulated host', errors.length === 0, errors.join(' | '));
await page.screenshot({ path: join(process.argv[2] || dir, 'host-export.png') });

// CPU fallback renderer
const page2 = await ctx.newPage();
const errors2 = [];
page2.on('pageerror', (e) => errors2.push(e.message));
await page2.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
await page2.goto('file://' + join(root, 'dist', 'teinte.html') + '#cpu');
await page2.waitForFunction(() => window.__teinte && window.__teinte.lut.data, null, { timeout: 15000 });
const kind = await page2.evaluate(() => window.__teinte.view().kind);
await page2.evaluate(() => window.__teinte.applyLook(window.__teinte.E.PRESETS[7]));
await page2.waitForTimeout(900);
const px = await page2.evaluate(() => {
  const t = window.__teinte;
  t.drawNow();
  const c = document.getElementById('view');
  const r = t.imageRect();
  const s = c.width / window.innerWidth;
  const d = c.getContext('2d').getImageData(Math.round((r.x + r.w / 2) * s), Math.round((r.y + r.h / 3) * s), 1, 1).data;
  return Array.from(d);
});
check('CPU fallback draws the graded image', kind === 'cpu' && px[3] === 255 && px[0] + px[1] + px[2] > 20, kind + ' ' + px.join(','));
check('no errors with CPU fallback', errors2.length === 0, errors2.join(' | '));
await page2.screenshot({ path: join(process.argv[2] || dir, 'cpu-fallback.png') });
await browser.close();
server.close();
console.log(failed ? `${failed} check(s) failed` : 'all host/fallback checks passed');
process.exit(failed ? 1 : 0);
