import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const E = require('../src/engine.js');

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} expected ${b}, got ${a} (eps ${eps})`);

test('Rec.2020 -> Rec.709 matrix matches the published values', () => {
  const m = E.matrices.M2020_709;
  const ref = [1.6605, -0.5876, -0.0728, -0.1246, 1.1329, -0.0083, -0.0182, -0.1006, 1.1187];
  ref.forEach((v, i) => near(m[i], v, 2e-4, `m[${i}]`));
});

test('Apple Log curve: reference points, continuity and round trip', () => {
  near(E.linearToAppleLog(0.18), 0.4883, 5e-4, '18% grey');
  near(E.linearToAppleLog(0), 0.15048, 5e-4, 'black');
  near(E.linearToAppleLog(12.0), 1.0, 2e-4, 'top of range');
  // continuity at the toe/log junction
  near(E.linearToAppleLog(0.01 - 1e-9), E.linearToAppleLog(0.01 + 1e-9), 1e-6, 'continuity');
  for (const x of [-0.05, -0.01, 0, 0.002, 0.01, 0.05, 0.18, 0.9, 3, 11]) {
    near(E.appleLogToLinear(E.linearToAppleLog(x)), x, 1e-9, `round trip ${x}`);
  }
});

test('tone curve pins mid grey and white, and inverts exactly', () => {
  const t = E.baseTone;
  near(Math.pow(E.toneFwd(t, 0.18), 1 / 2.4), 0.42, 1e-9, 'mid grey code');
  near(E.toneFwd(t, 12), 1, 1e-12, 'white');
  for (const x of [0.0001, 0.01, 0.18, 1, 5, 11.9]) near(E.toneInv(t, E.toneFwd(t, x)), x, 1e-9 * Math.max(1, x), `inv ${x}`);
  for (const c of [0.94, 1.5, 2.4]) {
    const tt = E.makeTone(c, 12);
    near(Math.pow(E.toneFwd(tt, 0.18), 1 / 2.4), 0.42, 1e-9, `mid grey for contrast ${c}`);
  }
});

test('Rec.709 profile with neutral settings is an exact identity', () => {
  const N = 17;
  const lut = E.buildLut(E.defaultParams(), 'rec709', N);
  let maxErr = 0, k = 0;
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    maxErr = Math.max(maxErr, Math.abs(lut[k++] - r / (N - 1)), Math.abs(lut[k++] - g / (N - 1)), Math.abs(lut[k++] - b / (N - 1)));
  }
  assert.ok(maxErr < 1e-6, 'max error ' + maxErr);
});

test('Rec.709 identity also holds through the creative path (zero but active controls)', () => {
  // temperature exactly 0 but a curve point moved back to identity, etc. -> still identity
  const p = E.defaultParams();
  p.curves.master = [0, 0.25, 0.5, 0.75, 1];
  const tr = E.makeTransform(p, 'rec709');
  for (const v of [0, 0.1, 0.33, 0.5, 0.77, 1]) {
    const o = tr.evaluate(v, v * 0.8, 1 - v);
    near(o[0], v, 1e-6); near(o[1], v * 0.8, 1e-6); near(o[2], 1 - v, 1e-6);
  }
});

test('Apple Log neutral conversion: grey scale lands where Rec.709 expects it', () => {
  const tr = E.makeTransform(E.defaultParams(), 'applelog');
  const grey = (lin) => tr.evaluate(E.linearToAppleLog(lin), E.linearToAppleLog(lin), E.linearToAppleLog(lin))[1];
  near(grey(0.18), 0.42, 1e-6, 'mid grey');
  near(grey(0), 0, 1e-6, 'black');
  near(tr.evaluate(1, 1, 1)[0], 1, 1e-4, 'max code -> white');
  let prev = -1;
  for (let s = -8; s <= 6; s += 0.25) {
    const v = grey(0.18 * Math.pow(2, s));
    assert.ok(v >= prev - 1e-9, `monotonic at ${s} stops`);
    prev = v;
  }
  // a neutral grey must stay neutral
  const o = tr.evaluate(0.5, 0.5, 0.5);
  near(o[0], o[1], 1e-6); near(o[1], o[2], 1e-6);
});

test('simulated Apple Log of a photo comes back unchanged through the neutral LUT', () => {
  const tr = E.makeTransform(E.defaultParams(), 'applelog');
  const samples = [[0.5, 0.5, 0.5], [0.8, 0.6, 0.5], [0.2, 0.3, 0.45], [0.9, 0.9, 0.85], [0.05, 0.04, 0.06], [0.7, 0.55, 0.4]];
  for (const s of samples) {
    const logv = E.displayToAppleLog(s[0], s[1], s[2]);
    const o = tr.evaluate(logv[0], logv[1], logv[2]);
    for (let i = 0; i < 3; i++) near(o[i], s[i], 2e-4, `sample ${s} ch ${i}`);
  }
  // saturated colours inside Rec.709 must survive untouched too
  for (const s of [[0.6, 0.45, 0.2], [0.9, 0.2, 0.1], [0.1, 0.3, 0.9], [0.1, 0.8, 0.9], [1, 0, 0]]) {
    const logv = E.displayToAppleLog(s[0], s[1], s[2]);
    const o = tr.evaluate(logv[0], logv[1], logv[2]);
    for (let i = 0; i < 3; i++) near(o[i], s[i], 2e-4, `saturated ${s} ch ${i}`);
  }
});

test('Apple Log colours wider than Rec.709 are brought in without clipping hue', () => {
  const tr = E.makeTransform(E.defaultParams(), 'applelog');
  // pure Rec.2020 green at mid grey level: far outside Rec.709
  const g = E.linearToAppleLog(0.4);
  const o = tr.evaluate(E.linearToAppleLog(0), g, E.linearToAppleLog(0));
  assert.ok(o[1] > o[0] + 0.3 && o[1] > o[2] + 0.3, 'still clearly green: ' + o.map((v) => v.toFixed(3)));
  o.forEach((v) => assert.ok(v >= 0 && v <= 1));
  // perceived hue kept: OKLab hue of the result close to the hue of the source colour
  const m = E.matrices.M2020_709;
  const lab = [0, 0, 0], lab2 = [0, 0, 0];
  E.linToOklab(m[1] * 0.4, m[4] * 0.4, m[7] * 0.4, lab);
  E.linToOklab(Math.pow(o[0], 2.4), Math.pow(o[1], 2.4), Math.pow(o[2], 2.4), lab2);
  const hue = (l) => (Math.atan2(l[2], l[1]) * 180) / Math.PI;
  assert.ok(Math.abs(hue(lab) - hue(lab2)) < 8, `hue ${hue(lab).toFixed(1)} vs ${hue(lab2).toFixed(1)}`);
});

test('every preset and 500 random looks give finite, in-range values with no tonal reversal', () => {
  const looks = E.PRESETS.map((l) => l.params);
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 500; i++) looks.push(E.randomLook(rng).params);
  for (const prof of ['applelog', 'rec709']) {
    for (const p of looks) {
      const tr = E.makeTransform(p, prof);
      let prevY = -1;
      for (let i = 0; i <= 64; i++) {
        const v = i / 64;
        const o = tr.evaluate(v, v, v);
        o.forEach((c) => assert.ok(Number.isFinite(c) && c >= 0 && c <= 1, 'range'));
        const Y = 0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2];
        assert.ok(Y >= prevY - 0.004, `grey ramp reversal (${prof}) at ${v}: ${Y} < ${prevY}`);
        prevY = Y;
      }
      for (const c of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1], [1, 0, 1], [0.3, 0.9, 0.1]]) {
        tr.evaluate(c[0], c[1], c[2]).forEach((x) => assert.ok(Number.isFinite(x) && x >= 0 && x <= 1));
      }
    }
  }
});

test('intensity 0 gives the neutral transform, 0.5 is halfway', () => {
  const look = E.PRESETS.find((l) => l.id === 'teal-orange').params;
  for (const prof of ['applelog', 'rec709']) {
    const p0 = { ...look, intensity: 0 };
    const t0 = E.makeTransform(p0, prof), tn = E.makeTransform(E.defaultParams(), prof);
    const t1 = E.makeTransform(look, prof), th = E.makeTransform({ ...look, intensity: 0.5 }, prof);
    for (const c of [[0.2, 0.4, 0.6], [0.7, 0.5, 0.3]]) {
      const a = t0.evaluate(...c), n = tn.evaluate(...c), full = t1.evaluate(...c), half = th.evaluate(...c);
      for (let i = 0; i < 3; i++) {
        near(a[i], n[i], 1e-6);
        near(half[i], (n[i] + full[i]) / 2, 1e-6);
      }
    }
  }
});

test('controls move colours the right way', () => {
  const ev = (patch, rgb, prof = 'rec709') => {
    const p = E.sanitizeParams({ ...E.defaultParams(), ...patch });
    return E.makeTransform(p, prof).evaluate(...rgb);
  };
  const g = [0.42, 0.42, 0.42];
  const warm = ev({ temperature: 0.6 }, g);
  assert.ok(warm[0] > warm[2] + 0.03, 'warmer: red above blue');
  const cool = ev({ temperature: -0.6 }, g);
  assert.ok(cool[2] > cool[0] + 0.03, 'cooler: blue above red');
  const magenta = ev({ tint: 0.8 }, g);
  assert.ok(magenta[1] < magenta[0] && magenta[1] < magenta[2], 'tint + = magenta');
  assert.ok(ev({ exposure: 1 }, g)[1] > 0.55, 'exposure +1');
  assert.ok(ev({ saturation: -1 }, [0.8, 0.3, 0.2]).every((c, i, a) => Math.abs(c - a[0]) < 1e-6), 'saturation -1 is grey');
  // teal shadows: dark grey gets bluer than red, bright grey barely changes
  const teal = { wheels: { shadows: E.wheelFromHue(190, 0.8), midtones: { x: 0, y: 0, lum: 0 }, highlights: { x: 0, y: 0, lum: 0 } } };
  const dark = ev(teal, [0.15, 0.15, 0.15]);
  assert.ok(dark[2] > dark[0] + 0.02, 'teal shadows on a dark grey');
  const bright = ev(teal, [0.9, 0.9, 0.9]);
  assert.ok(Math.abs(bright[2] - bright[0]) < 0.01, 'highlights untouched by the shadow wheel');
  // blacks: fade lifts black, crush keeps it at 0 and darkens low values
  assert.ok(ev({ blacks: 1 }, [0, 0, 0])[0] > 0.15, 'matte black');
  assert.ok(ev({ blacks: -1 }, [0.05, 0.05, 0.05])[0] === 0, 'crushed black');
  // contrast keeps mid grey and spreads the rest
  const hi = ev({ contrast: 0.8 }, [0.7, 0.7, 0.7])[0], lo = ev({ contrast: 0.8 }, [0.25, 0.25, 0.25])[0];
  near(ev({ contrast: 0.8 }, g)[0], 0.42, 1e-6, 'contrast pivot');
  assert.ok(hi > 0.7 && lo < 0.25, 'contrast spreads tones');
});

test('colour mixer: hue shift of greens leaves reds alone', () => {
  const i = E.BANDS.findIndex((b) => b.id === 'green');
  const p = E.defaultParams();
  p.mixer.hue[i] = 1;
  p.mixer.sat[i] = -1;
  const tr = E.makeTransform(p, 'rec709');
  const red = tr.evaluate(0.8, 0.2, 0.15);
  near(red[0], 0.8, 0.01); near(red[1], 0.2, 0.01); near(red[2], 0.15, 0.01);
  const green = tr.evaluate(0.25, 0.7, 0.2);
  const spread = Math.max(...green) - Math.min(...green);
  assert.ok(spread < 0.1, 'greens desaturated, spread ' + spread);
});

test('sanitizeParams repairs anything thrown at it', () => {
  const p = E.sanitizeParams({ exposure: 99, contrast: 'abc', wheels: { shadows: { x: 3, y: 4, lum: -7 } }, mixer: { hue: [5, null, 'x'] }, curves: { r: [2, -1] } });
  assert.equal(p.exposure, 3);
  assert.equal(p.contrast, 0);
  near(Math.hypot(p.wheels.shadows.x, p.wheels.shadows.y), 1, 1e-12);
  assert.equal(p.wheels.shadows.lum, -1);
  assert.deepEqual(p.mixer.hue, [1, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(p.curves.r, [1, 0, 0.5, 0.75, 1]);
  assert.deepEqual(E.sanitizeParams(null), E.defaultParams());
});

test('.cube text follows the Adobe/Resolve layout and parses back', () => {
  const N = 17;
  const look = E.PRESETS[1];
  const data = E.buildLut(look.params, 'applelog', N);
  const text = E.cubeText(data, N, { title: 'Été « doux »', profile: 'applelog' });
  const lines = text.trimEnd().split('\n');
  assert.equal(lines.length, N * N * N + 4);
  assert.equal(lines[2], 'TITLE "Ete doux"');
  assert.equal(lines[3], 'LUT_3D_SIZE 17');
  assert.match(lines[4], /^\d\.\d{6} \d\.\d{6} \d\.\d{6}$/);
  assert.ok(/^[\x09\x0a\x20-\x7e]*$/.test(text), 'pure ASCII');
  const parsed = E.parseCube(text);
  assert.equal(parsed.N, N);
  for (let i = 0; i < data.length; i++) near(parsed.data[i], data[i], 6e-7);
  assert.equal(E.cubeFileName('Été doux', 'applelog', 33), 'Ete_doux_AppleLog_33.cube');
  // red index runs fastest: second entry is r = 1/(N-1), g = b = 0
  const tr = E.makeTransform(look.params, 'applelog');
  const second = tr.evaluate(1 / (N - 1), 0, 0);
  near(parsed.data[3], second[0], 1e-6);
  near(parsed.data[4], second[1], 1e-6);
});

test('zip archive opens with a standard unzip tool', async () => {
  const text = E.cubeText(E.buildLut(E.PRESETS[2].params, 'rec709', 17), 17, { title: 'Heure doree', profile: 'rec709' });
  const zip = await E.makeZip([{ name: 'Heure_doree_Rec709_17.cube', data: text }]);
  const dir = mkdtempSync(join(tmpdir(), 'teinte-'));
  const f = join(dir, 'look.zip');
  writeFileSync(f, zip);
  const out = execFileSync('python3', ['-I', '-c',
    'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; n=z.namelist()[0]; d=z.read(n).decode(); print(n, len(d), z.infolist()[0].compress_type)', f]).toString().trim();
  const [name, len, method] = out.split(' ');
  assert.equal(name, 'Heure_doree_Rec709_17.cube');
  assert.equal(Number(len), text.length);
  assert.equal(method, '8', 'deflated');
  // stored variant too
  const stored = E.zipEntries([{ name: 'a.cube', data: 'LUT_3D_SIZE 2\n' }]);
  writeFileSync(f, stored);
  execFileSync('python3', ['-I', '-c', 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; assert z.read("a.cube")==b"LUT_3D_SIZE 2\\n"', f]);
});

test('described looks map onto the wheels and mixer', () => {
  const p = E.paramsFromDescription({ contrast: 0.4, shadowsColor: { hue: 180, amount: 0.5 }, colors: { blue: { sat: -0.5 } }, bogus: 3 });
  near(p.contrast, 0.4, 1e-12);
  near(E.hueOfWheel(p.wheels.shadows), 180, 1e-9);
  near(Math.hypot(p.wheels.shadows.x, p.wheels.shadows.y), 0.5, 1e-12);
  assert.equal(p.mixer.sat[5], -0.5);
});

test('performance: a 33-point LUT builds quickly', () => {
  const look = E.PRESETS.find((l) => l.id === 'pellicule-70').params;
  E.buildLut(look, 'applelog', 33);
  const t0 = performance.now();
  for (let i = 0; i < 5; i++) E.buildLut(look, 'applelog', 33);
  const ms = (performance.now() - t0) / 5;
  console.log(`    33^3 LUT (all stages on): ${ms.toFixed(1)} ms`);
  const t1 = performance.now();
  E.buildLut(look, 'applelog', 65);
  console.log(`    65^3 LUT: ${(performance.now() - t1).toFixed(0)} ms`);
  assert.ok(ms < 200);
});
