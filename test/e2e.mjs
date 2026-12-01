// End-to-end check of the built standalone page in headless Chromium at iPhone size.
// Usage: node test/e2e.mjs [outDir]
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const E = require('../src/engine.js');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || join(root, 'test', 'shots');
mkdirSync(out, { recursive: true });

const errors = [];
const results = [];
const check = (name, ok, info) => { results.push({ name, ok, info }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? ' - ' + info : '')); };

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
// no network in the test: answer the font stylesheet with an empty one (the page falls back to system fonts)
await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));

await page.goto('file://' + join(root, 'dist', 'teinte.html'));
await page.waitForFunction(() => window.__teinte && window.__teinte.lut.data && window.__teinte.lut.N === 33 && window.__teinte.src.kind === 'sample', null, { timeout: 15000 });
const first = await page.evaluate(() => ({ scene: window.__teinte.S.sceneId, enc: window.__teinte.src.encoding, split: window.__teinte.S.split }));
check('opens on the Apple Log sample with before/after split', first.scene === 'venise' && first.enc === 'applelog' && first.split === true, JSON.stringify(first));
const kind = await page.evaluate(() => window.__teinte.view().kind);
check('renderer', kind === 'webgl2', kind);

// pixel probe: centre of the image rect, read right after a synchronous draw
const probe = (fu = 0.5, fv = 0.5) => page.evaluate(([fu, fv]) => {
  const t = window.__teinte;
  t.drawNow();
  const c = document.getElementById('view');
  const r = t.imageRect();
  const tmp = document.createElement('canvas');
  tmp.width = c.width; tmp.height = c.height;
  const g = tmp.getContext('2d');
  g.drawImage(c, 0, 0);
  const s = c.width / window.innerWidth;
  const d = g.getImageData(Math.round((r.x + r.w * fu) * s), Math.round((r.y + r.h * fv) * s), 1, 1).data;
  return [d[0], d[1], d[2], d[3]];
}, [fu, fv]);

await page.screenshot({ path: join(out, '01-welcome.png') });
check('welcome shown', await page.isVisible('#welcome'));
await page.click('#welcomeGo');
await page.waitForTimeout(300);
const p0 = await probe(0.75, 0.3);
check('image drawn', p0[3] === 255 && p0[0] + p0[1] + p0[2] > 30, 'sky pixel ' + p0.join(','));
// left of the split: the raw Apple Log signal, or the conversion without look
const logPx = await probe(0.25, 0.75);
await page.evaluate(() => window.__teinte.setBeforeMode('neutral'));
const neutralPx = await probe(0.25, 0.75);
await page.evaluate(() => window.__teinte.setBeforeMode('log'));
const tag = await page.textContent('#beforeTag');
check('before side shows raw Log, or the neutral conversion', Math.abs(logPx[0] - neutralPx[0]) + Math.abs(logPx[1] - neutralPx[1]) + Math.abs(logPx[2] - neutralPx[2]) > 15 && /Log brut/.test(tag), logPx.join(',') + ' vs ' + neutralPx.join(',') + ' tag ' + tag);
await page.screenshot({ path: join(out, '02-looks.png') });

// preset card
await page.click('.card[data-id="teal-orange"]');
await page.waitForTimeout(900);
const st1 = await page.evaluate(() => ({ id: window.__teinte.S.lookId, name: window.__teinte.S.name, N: window.__teinte.lut.N }));
check('preset applied', st1.id === 'teal-orange' && st1.name === 'Teal & Orange' && st1.N === 33, JSON.stringify(st1));
const p1 = await probe(0.75, 0.3);
check('preview changed by look', Math.abs(p1[0] - p0[0]) + Math.abs(p1[1] - p0[1]) + Math.abs(p1[2] - p0[2]) > 6, p0.join(',') + ' -> ' + p1.join(','));
await page.screenshot({ path: join(out, '03-teal-orange.png') });

// tones: wheel drag + gem drop
await page.click('#tab-tones');
await page.waitForTimeout(250);
const wheel = await page.locator('.wheel[data-zone="shadows"]').boundingBox();
const before = await page.evaluate(() => ({ ...window.__teinte.S.params.wheels.shadows }));
await page.mouse.move(wheel.x + wheel.width / 2, wheel.y + wheel.height / 2);
await page.mouse.down();
await page.mouse.move(wheel.x + wheel.width / 2 + 10, wheel.y + wheel.height / 2 - 4, { steps: 3 });
await page.mouse.move(wheel.x + wheel.width / 2 + 30, wheel.y + wheel.height / 2 - 20, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(300);
const afterW = await page.evaluate(() => ({ ...window.__teinte.S.params.wheels.shadows }));
check('wheel drag moves puck', afterW.x > before.x + 0.2 && afterW.y > before.y + 0.1, JSON.stringify(before) + ' -> ' + JSON.stringify(afterW));
const gem = await page.locator('.gem').nth(1).boundingBox();
const rect = await page.evaluate(() => window.__teinte.imageRect());
const zonesBefore = await page.evaluate(() => JSON.stringify(window.__teinte.S.params.wheels));
await page.mouse.move(gem.x + gem.width / 2, gem.y + gem.height / 2);
await page.mouse.down();
await page.mouse.move(gem.x + 30, gem.y - 60, { steps: 4 });
await page.mouse.move(rect.x + rect.w * 0.66, rect.y + rect.h * 0.4 + 40, { steps: 8 });
await page.screenshot({ path: join(out, '04-gem-drag.png') });
await page.mouse.up();
await page.waitForTimeout(500);
const zonesAfter = await page.evaluate(() => JSON.stringify(window.__teinte.S.params.wheels));
const toastText = await page.textContent('#toast');
check('gem drop tints a zone', zonesAfter !== zonesBefore && /\+ ambre/.test(toastText), toastText);
await page.screenshot({ path: join(out, '05-tones.png') });

// light: drag exposure
await page.click('#tab-light');
await page.waitForTimeout(250);
const track = await page.locator('#panel-light [data-param="exposure"] .sl-track').boundingBox();
const exp0 = await page.evaluate(() => window.__teinte.S.params.exposure);
await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2);
await page.mouse.down();
await page.mouse.move(track.x + track.width / 2 + 40, track.y + track.height / 2, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
const exp1 = await page.evaluate(() => window.__teinte.S.params.exposure);
check('exposure slider drags', exp1 > exp0 + 0.3, exp0 + ' -> ' + exp1.toFixed(3));
await page.screenshot({ path: join(out, '06-light.png') });

// undo returns the exposure
await page.click('#btnUndo');
await page.waitForTimeout(200);
const exp2 = await page.evaluate(() => window.__teinte.S.params.exposure);
check('undo', Math.abs(exp2 - exp0) < 1e-9, exp2);

// colours: pick a band by tapping the sky (top of the lake scene)
await page.click('#tab-colors');
await page.waitForTimeout(250);
await page.mouse.click(rect.x + rect.w * 0.2, rect.y + rect.h * 0.08);
await page.waitForTimeout(250);
const band = await page.evaluate(() => window.__teinte.S.band);
check('colour pick selects a band', band >= 0 && band < 8, 'band ' + band);
await page.screenshot({ path: join(out, '07-colors.png') });

// curves: drag the 0.75 point up
await page.click('#tab-curves');
await page.waitForTimeout(300);
const box = await page.locator('.curve-box').boundingBox();
await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.25);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.12, { steps: 5 });
await page.mouse.up();
await page.waitForTimeout(300);
const cv = await page.evaluate(() => window.__teinte.S.params.curves.master[3]);
check('curve point moves', cv > 0.8, cv.toFixed(3));
await page.screenshot({ path: join(out, '08-curves.png') });

// export (standalone page -> direct .cube download)
await page.click('#tab-export');
await page.waitForTimeout(250);
await page.click('#sizeSeg button[data-size="17"]');
await page.fill('#lutName', 'Mon été test');
await page.screenshot({ path: join(out, '09-export.png') });
const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#btnExport')]);
const file = join(out, download.suggestedFilename());
await download.saveAs(file);
check('file name', download.suggestedFilename() === 'Mon_ete_test_AppleLog_17.cube', download.suggestedFilename());
const parsed = E.parseCube(readFileSync(file, 'utf8'));
const state = await page.evaluate(() => ({ params: window.__teinte.S.params, profile: window.__teinte.S.profile }));
const ref = E.buildLut(state.params, state.profile, 17);
let maxDiff = 0;
for (let i = 0; i < ref.length; i++) maxDiff = Math.max(maxDiff, Math.abs(ref[i] - parsed.data[i]));
check('exported .cube equals engine output', parsed.N === 17 && maxDiff < 1e-6, 'N=' + parsed.N + ' maxDiff=' + maxDiff.toExponential(2));
await page.waitForTimeout(400);
await page.screenshot({ path: join(out, '10-exported.png') });

// Rec.709 + Neutre -> identity LUT in the preview pipeline
await page.evaluate(() => { window.__teinte.setProfile('rec709'); });
await page.click('#tab-looks');
await page.click('.card[data-id="neutre"]');
await page.waitForTimeout(900);
const ident = await page.evaluate(() => {
  const { lut } = window.__teinte;
  const N = lut.N; let m = 0, k = 0;
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    m = Math.max(m, Math.abs(lut.data[k++] - r / (N - 1)), Math.abs(lut.data[k++] - g / (N - 1)), Math.abs(lut.data[k++] - b / (N - 1)));
  }
  return { m, N };
});
check('Rec.709 neutral is identity in the app', ident.m < 1e-5, JSON.stringify(ident));

// Rec.709 profile with an Apple Log sample: the sample is shown converted, before = identity
await page.screenshot({ path: join(out, '11-split-rec709.png') });
await page.click('#btnSplit');
await page.waitForTimeout(150);
check('split toggles off', await page.evaluate(() => window.__teinte.S.split === false && document.getElementById('split').hidden));
await page.click('#btnSplit');
await page.click('#btnImage');
await page.waitForTimeout(900);
await page.screenshot({ path: join(out, '12-image-modal.png') });
await page.click('.scene[data-scene="shanghai"]');
await page.waitForFunction(() => window.__teinte.S.sceneId === 'shanghai', null, { timeout: 5000 });
await page.waitForTimeout(300);
await page.click('#btnProfile');
await page.waitForTimeout(300);
await page.screenshot({ path: join(out, '13-profile-modal.png') });
await page.click('.choice[data-profile="applelog"]');
await page.waitForTimeout(300);
await page.click('.card[data-id="neon"]');
await page.waitForTimeout(900);
await page.screenshot({ path: join(out, '14-neon.png') });

// collapse sheet
await page.click('#grabber');
await page.waitForTimeout(300);
await page.screenshot({ path: join(out, '15-collapsed.png') });

// wide layout
await page.setViewportSize({ width: 1280, height: 800 });
await page.waitForTimeout(500);
await page.screenshot({ path: join(out, '16-wide.png') });

// persistence across reload
const nameBefore = await page.evaluate(() => window.__teinte.S.name);
await page.waitForTimeout(500);
await page.reload();
await page.waitForFunction(() => window.__teinte && window.__teinte.lut.data && window.__teinte.src.kind, null, { timeout: 15000 });
const after = await page.evaluate(() => ({ name: window.__teinte.S.name, scene: window.__teinte.S.sceneId }));
check('state survives reload', after.name === nameBefore && after.scene === 'shanghai', nameBefore + ' / ' + JSON.stringify(after));

check('no console errors', errors.length === 0, errors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
