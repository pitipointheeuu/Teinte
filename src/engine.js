/*
 * Teinte LUT Lab - colour engine
 * Pure functions, no DOM. Runs in the browser (window.TeinteEngine) and in Node (module.exports).
 *
 * One LUT lattice point (input code values r,g,b in [0,1]) goes through:
 *   1. Input -> scene-linear light, Rec.709 primaries (negative components allowed)
 *        Apple Log : Apple Log decode -> linear Rec.2020 -> 3x3 -> linear Rec.709
 *        Rec.709   : code^2.4 (display light) -> inverse of the base tone curve
 *   2. Creative grade, in scene-linear light
 *        white balance (Bradford) -> exposure -> tonal zones + colour wheels (gains in stops)
 *        -> OKLab colour mixer / saturation / vibrance -> gamut fit
 *   3. Output
 *        filmic tone curve (contrast, whites) -> Rec.709 gamma 2.4 -> curves -> blacks (crush / matte)
 *        -> intensity mix with the neutral transform -> clamp
 * With every control at neutral the Rec.709 profile is an exact identity, and the Apple Log
 * profile is a clean technical conversion Apple Log -> Rec.709.
 */
(function (global) {
  'use strict';

  // ------------------------------------------------------------------ math
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function mul3(a, b) {
    const o = new Array(9);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
      }
    }
    return o;
  }
  function inv3(m) {
    const [a, b, c, d, e, f, g, h, i] = m;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    return [
      A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
      B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
      C / det, -(a * h - b * g) / det, (a * e - b * d) / det,
    ];
  }
  function mulVec(m, x, y, z) {
    return [
      m[0] * x + m[1] * y + m[2] * z,
      m[3] * x + m[4] * y + m[5] * z,
      m[6] * x + m[7] * y + m[8] * z,
    ];
  }
  const transpose3 = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

  // ------------------------------------------------------------------ colour spaces
  function rgbToXyzMatrix(p) {
    const xyz = (c) => [c[0] / c[1], 1, (1 - c[0] - c[1]) / c[1]];
    const R = xyz(p.r), G = xyz(p.g), B = xyz(p.b), W = xyz(p.w);
    const P = [R[0], G[0], B[0], R[1], G[1], B[1], R[2], G[2], B[2]];
    const S = mulVec(inv3(P), W[0], W[1], W[2]);
    return [
      P[0] * S[0], P[1] * S[1], P[2] * S[2],
      P[3] * S[0], P[4] * S[1], P[5] * S[2],
      P[6] * S[0], P[7] * S[1], P[8] * S[2],
    ];
  }
  const D65 = [0.3127, 0.329];
  const PRIM_709 = { r: [0.64, 0.33], g: [0.3, 0.6], b: [0.15, 0.06], w: D65 };
  const PRIM_2020 = { r: [0.708, 0.292], g: [0.17, 0.797], b: [0.131, 0.046], w: D65 };
  const M709_XYZ = rgbToXyzMatrix(PRIM_709);
  const MXYZ_709 = inv3(M709_XYZ);
  const M2020_709 = mul3(MXYZ_709, rgbToXyzMatrix(PRIM_2020));
  const M709_2020 = inv3(M2020_709);
  const LR = M709_XYZ[3], LG = M709_XYZ[4], LB = M709_XYZ[5]; // Rec.709 luminance weights

  // ------------------------------------------------------------------ Apple Log (Apple Log Profile white paper, 2023)
  const AL_R0 = -0.05641088, AL_RT = 0.01, AL_C = 47.28711236;
  const AL_B = 0.00964052, AL_G = 0.08550479, AL_D = 0.69336945;
  const AL_PT = AL_C * (AL_RT - AL_R0) * (AL_RT - AL_R0);
  function appleLogToLinear(P) {
    if (P >= AL_PT) return Math.pow(2, (P - AL_D) / AL_G) - AL_B;
    if (P >= 0) return Math.sqrt(P / AL_C) + AL_R0;
    return AL_R0;
  }
  function linearToAppleLog(R) {
    if (R >= AL_RT) return AL_G * Math.log2(R + AL_B) + AL_D;
    if (R >= AL_R0) return AL_C * (R - AL_R0) * (R - AL_R0);
    return 0;
  }

  // ------------------------------------------------------------------ filmic tone curve
  // Display light d = w * x^c / (x^c + K), pinned so that 18% grey -> code MID_CODE and xMax -> white.
  const MID_GREY = 0.18;
  const MID_CODE = 0.42;
  const GAMMA = 2.4;
  const INV_GAMMA = 1 / GAMMA;
  const BASE_CONTRAST = 1.5;
  const BASE_WHITE = 12; // Apple Log code 1.0 is scene-linear ~12.0
  function makeTone(c, xMax) {
    const dmid = Math.pow(MID_CODE, GAMMA);
    const a = Math.pow(MID_GREY, c), b = Math.pow(xMax, c);
    const K = (a * b * (1 - dmid)) / (dmid * b - a);
    const w = (b + K) / b;
    return { c, K, w, xMax, invC: 1 / c };
  }
  function toneFwd(t, x) {
    if (!(x > 0)) return 0;
    const p = Math.pow(x, t.c);
    const d = (t.w * p) / (p + t.K);
    return d > 1 ? 1 : d;
  }
  function toneInv(t, d) {
    if (!(d > 0)) return 0;
    if (d >= 1) return t.xMax;
    return Math.pow((d * t.K) / (t.w - d), t.invC);
  }
  const BASE_TONE = makeTone(BASE_CONTRAST, BASE_WHITE);

  // Tone curve + gamma encode as one table, indexed by s = (x / xMax)^(1/4): two square roots
  // per channel instead of two pow() calls. Interpolation error stays below 1e-6.
  const TONE_TAB_SIZE = 8192;
  const toneTabCache = new Map();
  function toneTable(t) {
    const key = t.c.toFixed(9) + '|' + t.xMax.toFixed(9);
    let tab = toneTabCache.get(key);
    if (tab) return tab;
    tab = new Float64Array(TONE_TAB_SIZE + 2);
    for (let i = 0; i <= TONE_TAB_SIZE; i++) {
      const s = i / TONE_TAB_SIZE;
      tab[i] = Math.pow(toneFwd(t, s * s * s * s * t.xMax), INV_GAMMA);
    }
    tab[TONE_TAB_SIZE + 1] = 1;
    if (toneTabCache.size > 12) toneTabCache.delete(toneTabCache.keys().next().value);
    toneTabCache.set(key, tab);
    return tab;
  }
  function toneEncode(tab, invXMax, x) {
    if (!(x > 0)) return 0;
    const s = Math.sqrt(Math.sqrt(x * invXMax));
    if (s >= 1) return 1;
    const f = s * TONE_TAB_SIZE;
    const i = f | 0;
    return tab[i] + (tab[i + 1] - tab[i]) * (f - i);
  }
  const BASE_TAB = toneTable(BASE_TONE);
  const BASE_INV_XMAX = 1 / BASE_TONE.xMax;

  // Gamut: the grade works in linear Rec.709 but lets components go negative, so Apple Log colours
  // wider than Rec.709 survive the creative steps. Only at the end does `gamutFit` (in makeTransform)
  // pull out-of-gamut colours towards their own luminance until they fit, keeping hue and brightness.
  // In-gamut colours are never touched, which keeps the Rec.709 identity exact.

  // ------------------------------------------------------------------ white balance (Bradford, daylight locus)
  const BRADFORD = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296];
  const BRADFORD_INV = inv3(BRADFORD);
  function daylightXY(T) {
    T = clamp(T, 4000, 25000);
    const x = T <= 7000
      ? -4.607e9 / (T * T * T) + 2.9678e6 / (T * T) + 99.11 / T + 0.244063
      : -2.0064e9 / (T * T * T) + 1.9018e6 / (T * T) + 247.48 / T + 0.23704;
    return [x, -3 * x * x + 2.87 * x - 0.275];
  }
  const DAY_6504 = daylightXY(6504);
  function wbMatrix(temperature, tint) {
    if (temperature === 0 && tint === 0) return null;
    // A warmer look = assume a bluer illuminant and neutralise it (and vice versa).
    const mired = 1e6 / 6504 - temperature * 70;
    const day = daylightXY(1e6 / mired);
    let sx = D65[0] + (day[0] - DAY_6504[0]);
    let sy = D65[1] + (day[1] - DAY_6504[1]);
    // Magenta look = assume a greener illuminant (shift across the locus).
    sx += tint * 0.02 * -0.682;
    sy += tint * 0.02 * 0.731;
    const src = mulVec(BRADFORD, sx / sy, 1, (1 - sx - sy) / sy);
    const dst = mulVec(BRADFORD, D65[0] / D65[1], 1, (1 - D65[0] - D65[1]) / D65[1]);
    const D = [dst[0] / src[0], 0, 0, 0, dst[1] / src[1], 0, 0, 0, dst[2] / src[2]];
    const M = mul3(MXYZ_709, mul3(BRADFORD_INV, mul3(D, mul3(BRADFORD, M709_XYZ))));
    const n = mulVec(M, 1, 1, 1);
    const Y = LR * n[0] + LG * n[1] + LB * n[2];
    return M.map((v) => v / Y);
  }

  // ------------------------------------------------------------------ OKLab (Ottosson 2020), linear Rec.709 in/out
  function linToOklab(r, g, b, o) {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    o[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    o[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    o[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  }
  // rows of the LMS^3 -> linear Rec.709 matrix used by oklabToLin
  const OKM = [4.0767416621, -3.3077115913, 0.2309699292, -1.2684380046, 2.6097574011, -0.3413193965,
    -0.0041960863, -0.7034186147, 1.707614701];
  /** Root in (0,1) of c0 + c1 k + c2 k^2 + c3 k^3, given f(0) > 0 > f(1). Safeguarded Newton. */
  function cubicRoot01(c0, c1, c2, c3) {
    let lo = 0, hi = 1;
    const f1 = c0 + c1 + c2 + c3;
    let k = f1 < 0 ? c0 / (c0 - f1) : 0.5;
    for (let it = 0; it < 40; it++) {
      const f = ((c3 * k + c2) * k + c1) * k + c0;
      if (f > 0) lo = k; else hi = k;
      const df = (3 * c3 * k + 2 * c2) * k + c1;
      let kn = df !== 0 ? k - f / df : 0.5 * (lo + hi);
      if (!(kn > lo && kn < hi)) kn = 0.5 * (lo + hi);
      if (Math.abs(kn - k) < 1e-11 || hi - lo < 1e-11) return kn;
      k = kn;
    }
    return lo;
  }
  function oklabToLin(L, a, b, o) {
    const l = L + 0.3963377774 * a + 0.2158037573 * b;
    const m = L - 0.1055613458 * a - 0.0638541728 * b;
    const s = L - 0.0894841775 * a - 1.291485548 * b;
    const l3 = l * l * l, m3 = m * m * m, s3 = s * s * s;
    o[0] = 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
    o[1] = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
    o[2] = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3;
  }

  // ------------------------------------------------------------------ parameters
  const SCALARS = {
    exposure: { min: -3, max: 3, def: 0 },
    contrast: { min: -1, max: 1, def: 0 },
    highlights: { min: -1, max: 1, def: 0 },
    shadows: { min: -1, max: 1, def: 0 },
    whites: { min: -1, max: 1, def: 0 },
    blacks: { min: -1, max: 1, def: 0 },
    temperature: { min: -1, max: 1, def: 0 },
    tint: { min: -1, max: 1, def: 0 },
    saturation: { min: -1, max: 1, def: 0 },
    vibrance: { min: -1, max: 1, def: 0 },
    intensity: { min: 0, max: 1, def: 1 },
  };
  const ZONES = ['shadows', 'midtones', 'highlights'];
  // Colour mixer bands, centred on OKLab hue angles (degrees).
  const BANDS = [
    { id: 'red', name: 'Rouges', hue: 25, swatch: '#e5484d' },
    { id: 'orange', name: 'Oranges', hue: 60, swatch: '#f08a24' },
    { id: 'yellow', name: 'Jaunes', hue: 105, swatch: '#f2cc3a' },
    { id: 'green', name: 'Verts', hue: 145, swatch: '#46b85a' },
    { id: 'aqua', name: 'Aquas', hue: 195, swatch: '#2ec4c4' },
    { id: 'blue', name: 'Bleus', hue: 255, swatch: '#3e7bf0' },
    { id: 'purple', name: 'Violets', hue: 295, swatch: '#8e5cf0' },
    { id: 'magenta', name: 'Magentas', hue: 335, swatch: '#e04aa8' },
  ];
  const CURVE_X = [0, 0.25, 0.5, 0.75, 1];
  const CHANNELS = ['master', 'r', 'g', 'b'];

  const WHEEL_MAX = 0.75; // stops of tint at the rim of a wheel
  const WHEEL_LUM = 0.8; // stops of luminance for a wheel's lum control
  const TONAL_MAX = 1.2; // stops for shadows / highlights sliders
  const FADE_MAX = 0.18; // matte black lift (code value)
  const CRUSH_MAX = 0.12;
  const MIXER_HUE_MAX = (30 * Math.PI) / 180;

  function defaultParams() {
    const p = {};
    for (const k in SCALARS) p[k] = SCALARS[k].def;
    p.wheels = {};
    for (const z of ZONES) p.wheels[z] = { x: 0, y: 0, lum: 0 };
    p.mixer = { hue: [0, 0, 0, 0, 0, 0, 0, 0], sat: [0, 0, 0, 0, 0, 0, 0, 0], lum: [0, 0, 0, 0, 0, 0, 0, 0] };
    p.curves = {};
    for (const c of CHANNELS) p.curves[c] = CURVE_X.slice();
    return p;
  }
  function num(v, def) {
    const n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) ? n : def;
  }
  /** Returns a complete, deep-copied, range-checked parameter set (safe for stored or AI data). */
  function sanitizeParams(input) {
    const src = input && typeof input === 'object' ? input : {};
    const p = defaultParams();
    for (const k in SCALARS) p[k] = clamp(num(src[k], SCALARS[k].def), SCALARS[k].min, SCALARS[k].max);
    const w = src.wheels && typeof src.wheels === 'object' ? src.wheels : {};
    for (const z of ZONES) {
      const s = w[z] && typeof w[z] === 'object' ? w[z] : {};
      let x = num(s.x, 0), y = num(s.y, 0);
      const r = Math.hypot(x, y);
      if (r > 1) { x /= r; y /= r; }
      p.wheels[z] = { x, y, lum: clamp(num(s.lum, 0), -1, 1) };
    }
    const m = src.mixer && typeof src.mixer === 'object' ? src.mixer : {};
    for (const key of ['hue', 'sat', 'lum']) {
      const arr = Array.isArray(m[key]) ? m[key] : [];
      for (let i = 0; i < 8; i++) p.mixer[key][i] = clamp(num(arr[i], 0), -1, 1);
    }
    const c = src.curves && typeof src.curves === 'object' ? src.curves : {};
    for (const ch of CHANNELS) {
      const arr = Array.isArray(c[ch]) ? c[ch] : [];
      for (let i = 0; i < 5; i++) p.curves[ch][i] = clamp(num(arr[i], CURVE_X[i]), 0, 1);
    }
    return p;
  }
  function lerpParams(a, b, t) {
    const L = (x, y) => x + (y - x) * t;
    const o = defaultParams();
    for (const k in SCALARS) o[k] = L(a[k], b[k]);
    for (const z of ZONES) {
      for (const f of ['x', 'y', 'lum']) o.wheels[z][f] = L(a.wheels[z][f], b.wheels[z][f]);
    }
    for (const key of ['hue', 'sat', 'lum']) {
      for (let i = 0; i < 8; i++) o.mixer[key][i] = L(a.mixer[key][i], b.mixer[key][i]);
    }
    for (const ch of CHANNELS) {
      for (let i = 0; i < 5; i++) o.curves[ch][i] = L(a.curves[ch][i], b.curves[ch][i]);
    }
    return o;
  }
  function paramsEqual(a, b) {
    return JSON.stringify(sanitizeParams(a)) === JSON.stringify(sanitizeParams(b));
  }

  // ------------------------------------------------------------------ curves (monotone cubic, Fritsch-Carlson)
  function curveSlopes(ys) {
    const xs = CURVE_X, n = xs.length;
    const d = new Array(n - 1), m = new Array(n);
    for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
    return m;
  }
  function curveAt(ys, m, x) {
    const xs = CURVE_X;
    const i = Math.min(xs.length - 2, Math.max(0, Math.floor(x / 0.25)));
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i]
      + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  }
  function isIdentityCurve(ys) {
    for (let i = 0; i < 5; i++) if (Math.abs(ys[i] - CURVE_X[i]) > 1e-6) return false;
    return true;
  }
  /** 1D table of `size` samples, or null for an identity curve. */
  function buildCurveTable(ys, size) {
    if (isIdentityCurve(ys)) return null;
    const m = curveSlopes(ys);
    const tab = new Float32Array(size);
    for (let k = 0; k < size; k++) tab[k] = clamp01(curveAt(ys, m, k / (size - 1)));
    return tab;
  }
  function evalTable(tab, v) {
    if (!tab) return v;
    const f = clamp01(v) * (tab.length - 1);
    const i = f | 0;
    if (i >= tab.length - 1) return tab[tab.length - 1];
    const t = f - i;
    return tab[i] + (tab[i + 1] - tab[i]) * t;
  }

  // ------------------------------------------------------------------ colour wheels
  const TAU = Math.PI * 2;
  /** Wheel puck -> per-channel gain in stops, luminance-neutral. Angle = HSV hue (0 red, 120 green, 240 blue). */
  function wheelStops(wh) {
    const rho = Math.min(1, Math.hypot(wh.x, wh.y));
    if (rho < 1e-6) return [0, 0, 0];
    const amt = WHEEL_MAX * Math.pow(rho, 1.5);
    const th = Math.atan2(wh.y, wh.x);
    const r = Math.cos(th) * amt, g = Math.cos(th - TAU / 3) * amt, b = Math.cos(th - (2 * TAU) / 3) * amt;
    const m = LR * r + LG * g + LB * b;
    return [r - m, g - m, b - m];
  }
  function wheelFromHue(hueDeg, amount, lum) {
    const a = (hueDeg * Math.PI) / 180;
    const r = clamp(amount, 0, 1);
    return { x: Math.cos(a) * r, y: Math.sin(a) * r, lum: clamp(lum || 0, -1, 1) };
  }
  function hueOfWheel(wh) {
    let h = (Math.atan2(wh.y, wh.x) * 180) / Math.PI;
    if (h < 0) h += 360;
    return h;
  }

  // ------------------------------------------------------------------ profiles
  const PROFILES = {
    applelog: { id: 'applelog', label: 'Apple Log', short: 'AppleLog', input: 'Apple Log (Rec.2020)' },
    rec709: { id: 'rec709', label: 'Rec.709', short: 'Rec709', input: 'Rec.709 gamma 2.4' },
  };

  // ------------------------------------------------------------------ the transform
  /**
   * Builds the colour transform for a parameter set and an input profile.
   * Returns { evaluate(r,g,b,out), neutral(r,g,b,out), decode(v), evalDecoded(...) }.
   */
  function makeTransform(params, profileId) {
    const p = sanitizeParams(params);
    const log = profileId === 'applelog';
    const tone = makeTone(BASE_CONTRAST * Math.pow(1.6, p.contrast), BASE_WHITE * Math.pow(2, -1.5 * p.whites));
    const toneTab = toneTable(tone);
    const invXMax = 1 / tone.xMax;
    const wb = wbMatrix(p.temperature, p.tint);
    const expo = Math.pow(2, p.exposure);
    const tS = wheelStops(p.wheels.shadows);
    const tM = wheelStops(p.wheels.midtones);
    const tH = wheelStops(p.wheels.highlights);
    const lS = p.wheels.shadows.lum * WHEEL_LUM;
    const lM = p.wheels.midtones.lum * WHEEL_LUM;
    const lH = p.wheels.highlights.lum * WHEEL_LUM;
    const anyWheel = [tS, tM, tH].some((t) => t[0] !== 0 || t[1] !== 0 || t[2] !== 0) || lS !== 0 || lM !== 0 || lH !== 0;
    const zonesActive = anyWheel || p.shadows !== 0 || p.highlights !== 0;
    const mixerActive = ['hue', 'sat', 'lum'].some((k) => p.mixer[k].some((v) => v !== 0));
    const satF = 1 + p.saturation;
    const vib = p.vibrance;
    const colorActive = mixerActive || p.saturation !== 0 || vib !== 0;
    const colorSatOnly = colorActive && !mixerActive && vib === 0;
    const mixHue = p.mixer.hue.map((v) => v * MIXER_HUE_MAX);
    const mixSat = p.mixer.sat.slice();
    const mixLum = p.mixer.lum.slice();
    const bandHue = BANDS.map((b) => b.hue);
    const cM = buildCurveTable(p.curves.master, 1024);
    const cR = buildCurveTable(p.curves.r, 1024);
    const cG = buildCurveTable(p.curves.g, 1024);
    const cB = buildCurveTable(p.curves.b, 1024);
    const curvesActive = !!(cM || cR || cG || cB);
    const fade = p.blacks > 0 ? p.blacks * FADE_MAX : 0;
    const crush = p.blacks < 0 ? -p.blacks * CRUSH_MAX : 0;
    const fadeTint = [Math.pow(2, tS[0] * 1.6), Math.pow(2, tS[1] * 1.6), Math.pow(2, tS[2] * 1.6)];
    const mix = p.intensity;
    const lab = [0, 0, 0];
    const lin = [0, 0, 0];
    const tmp = [0, 0, 0];

    const decode = log
      ? appleLogToLinear
      : (v) => toneInv(BASE_TONE, Math.pow(clamp01(v), GAMMA));

    // decoded per-channel values -> scene-linear Rec.709 (in `lin`)
    function toLinear(R, G, B) {
      if (log) {
        lin[0] = M2020_709[0] * R + M2020_709[1] * G + M2020_709[2] * B;
        lin[1] = M2020_709[3] * R + M2020_709[4] * G + M2020_709[5] * B;
        lin[2] = M2020_709[6] * R + M2020_709[7] * G + M2020_709[8] * B;
      } else {
        lin[0] = R; lin[1] = G; lin[2] = B;
      }
    }
    const gl = [0, 0, 0], go = [0, 0, 0];
    // Out-of-gamut colour -> lower its OKLab chroma (same perceived hue and lightness) until it fits.
    // Each linear channel is a cubic polynomial of the chroma scale k, so the boundary is solved directly.
    function gamutFit(c) {
      const mn = Math.min(c[0], c[1], c[2]);
      if (mn >= 0) return;
      const mx = Math.max(c[0], c[1], c[2]);
      if (mn > -1e-7 * Math.abs(mx)) { // rounding noise, not a real excursion
        if (c[0] < 0) c[0] = 0;
        if (c[1] < 0) c[1] = 0;
        if (c[2] < 0) c[2] = 0;
        return;
      }
      const Y = LR * c[0] + LG * c[1] + LB * c[2];
      if (Y <= 0) { c[0] = c[1] = c[2] = 0; return; }
      linToOklab(c[0], c[1], c[2], gl);
      const L = gl[0];
      if (L > 1e-6) {
        const dl = 0.3963377774 * gl[1] + 0.2158037573 * gl[2];
        const dm = -0.1055613458 * gl[1] - 0.0638541728 * gl[2];
        const ds = -0.0894841775 * gl[1] - 1.291485548 * gl[2];
        const L2 = L * L, L3 = L2 * L;
        let k = 1;
        for (let ch = 0; ch < 3 && k > 0; ch++) {
          if (c[ch] >= 0) continue;
          const m0 = OKM[ch * 3], m1 = OKM[ch * 3 + 1], m2 = OKM[ch * 3 + 2];
          const c0 = (m0 + m1 + m2) * L3;
          const c1 = 3 * L2 * (m0 * dl + m1 * dm + m2 * ds);
          const c2 = 3 * L * (m0 * dl * dl + m1 * dm * dm + m2 * ds * ds);
          const c3 = m0 * dl * dl * dl + m1 * dm * dm * dm + m2 * ds * ds * ds;
          const r = c0 > 0 ? cubicRoot01(c0, c1, c2, c3) : 0;
          if (r < k) k = r;
        }
        oklabToLin(L, gl[1] * k, gl[2] * k, go);
        c[0] = go[0] > 0 ? go[0] : 0;
        c[1] = go[1] > 0 ? go[1] : 0;
        c[2] = go[2] > 0 ? go[2] : 0;
        return;
      }
      // imaginary colours (no valid OKLab lightness): pull towards luminance in linear light
      const k = Y / (Y - mn);
      c[0] = Y + (c[0] - Y) * k;
      c[1] = Y + (c[1] - Y) * k;
      c[2] = Y + (c[2] - Y) * k;
    }

    function neutralDecoded(cr, cg, cb, R, G, B, out) {
      if (!log) { out[0] = clamp01(cr); out[1] = clamp01(cg); out[2] = clamp01(cb); return; }
      toLinear(R, G, B);
      gamutFit(lin);
      out[0] = toneEncode(BASE_TAB, BASE_INV_XMAX, lin[0]);
      out[1] = toneEncode(BASE_TAB, BASE_INV_XMAX, lin[1]);
      out[2] = toneEncode(BASE_TAB, BASE_INV_XMAX, lin[2]);
    }

    function lookDecoded(R0, G0, B0, out) {
      toLinear(R0, G0, B0);
      let r = lin[0], g = lin[1], b = lin[2];
      if (wb) {
        const R = wb[0] * r + wb[1] * g + wb[2] * b;
        const G = wb[3] * r + wb[4] * g + wb[5] * b;
        const B = wb[6] * r + wb[7] * g + wb[8] * b;
        r = R; g = G; b = B;
      }
      if (expo !== 1) { r *= expo; g *= expo; b *= expo; }
      if (zonesActive) {
        const Y = LR * r + LG * g + LB * b;
        const u = Math.log2(Math.max(Y, 1e-6) / MID_GREY); // stops from mid grey
        const wS = 1 - smoothstep(-5, 0.5, u);
        const wH = smoothstep(-0.5, 5, u);
        const wM = Math.exp((-u * u) / 8);
        const dT = p.shadows * TONAL_MAX * (1 - smoothstep(-5, 0, u)) + p.highlights * TONAL_MAX * smoothstep(0, 5, u);
        const base = dT + wS * lS + wM * lM + wH * lH;
        r *= Math.pow(2, base + wS * tS[0] + wM * tM[0] + wH * tH[0]);
        g *= Math.pow(2, base + wS * tS[1] + wM * tM[1] + wH * tH[1]);
        b *= Math.pow(2, base + wS * tS[2] + wM * tM[2] + wH * tH[2]);
      }
      if (colorActive) {
        linToOklab(r, g, b, lab);
        let L = lab[0], A = lab[1], Bb = lab[2];
        const C2 = A * A + Bb * Bb;
        if (C2 > 1e-14 && L > 1e-6 && !(colorSatOnly)) {
          let C = Math.sqrt(C2);
          let h = Math.atan2(Bb, A);
          const rel = C / L;
          const mask = smoothstep(0.01, 0.1, rel);
          let f = satF;
          if (mixerActive) {
            let hd = (h * 180) / Math.PI;
            if (hd < 0) hd += 360;
            // partition of unity between neighbouring band centres
            let i0 = 7, t = 0;
            for (let i = 0; i < 8; i++) {
              const c0 = bandHue[i];
              const c1 = i === 7 ? bandHue[0] + 360 : bandHue[i + 1];
              const hh = i === 7 && hd < c0 ? hd + 360 : hd;
              if (hh >= c0 && hh < c1) { i0 = i; t = (hh - c0) / (c1 - c0); break; }
            }
            const i1 = (i0 + 1) % 8;
            const ca = Math.cos((t * Math.PI) / 2);
            const w0 = ca * ca, w1 = 1 - w0;
            const dh = (w0 * mixHue[i0] + w1 * mixHue[i1]) * mask;
            const ds = (w0 * mixSat[i0] + w1 * mixSat[i1]) * mask;
            const dl = (w0 * mixLum[i0] + w1 * mixLum[i1]) * mask;
            h += dh;
            f *= 1 + ds;
            if (dl !== 0) L *= Math.pow(2, dl / 3);
          }
          if (vib !== 0) {
            let hd = (h * 180) / Math.PI - 55; // skin hue in OKLab ~ 55 deg
            hd -= 360 * Math.round(hd / 360);
            const skin = Math.abs(hd) < 35 ? Math.pow(Math.cos((hd / 35) * (Math.PI / 2)), 2) : 0;
            f *= 1 + vib * 0.8 * (1 - smoothstep(0.02, 0.35, rel)) * (1 - 0.5 * skin);
          }
          C *= f > 0 ? f : 0;
          A = C * Math.cos(h);
          Bb = C * Math.sin(h);
        } else if (colorSatOnly) {
          // saturation alone scales chroma: no need for the hue angle
          const k = satF > 0 ? satF : 0;
          A *= k;
          Bb *= k;
        }
        oklabToLin(L, A, Bb, lab);
        r = lab[0]; g = lab[1]; b = lab[2];
      }
      tmp[0] = r; tmp[1] = g; tmp[2] = b;
      gamutFit(tmp);
      let R = toneEncode(toneTab, invXMax, tmp[0]);
      let G = toneEncode(toneTab, invXMax, tmp[1]);
      let B = toneEncode(toneTab, invXMax, tmp[2]);
      if (curvesActive) {
        if (cM) { R = evalTable(cM, R); G = evalTable(cM, G); B = evalTable(cM, B); }
        if (cR) R = evalTable(cR, R);
        if (cG) G = evalTable(cG, G);
        if (cB) B = evalTable(cB, B);
      }
      if (fade > 0) {
        const kr = 1 - R, kg = 1 - G, kb = 1 - B;
        R += fade * fadeTint[0] * kr * kr * kr * kr * kr;
        G += fade * fadeTint[1] * kg * kg * kg * kg * kg;
        B += fade * fadeTint[2] * kb * kb * kb * kb * kb;
      } else if (crush > 0) {
        const kr = 1 - R, kg = 1 - G, kb = 1 - B;
        R -= crush * kr * kr * kr * kr * kr;
        G -= crush * kg * kg * kg * kg * kg;
        B -= crush * kb * kb * kb * kb * kb;
      }
      out[0] = R; out[1] = G; out[2] = B;
    }

    const nOut = [0, 0, 0];
    function evalDecoded(cr, cg, cb, R, G, B, out) {
      lookDecoded(R, G, B, out);
      if (mix < 1) {
        neutralDecoded(cr, cg, cb, R, G, B, nOut);
        out[0] = nOut[0] + (out[0] - nOut[0]) * mix;
        out[1] = nOut[1] + (out[1] - nOut[1]) * mix;
        out[2] = nOut[2] + (out[2] - nOut[2]) * mix;
      }
      out[0] = clamp01(out[0]); out[1] = clamp01(out[1]); out[2] = clamp01(out[2]);
    }
    return {
      params: p,
      profile: log ? 'applelog' : 'rec709',
      decode,
      evalDecoded,
      evaluate(r, g, b, out) {
        evalDecoded(r, g, b, decode(r), decode(g), decode(b), out || (out = [0, 0, 0]));
        return out;
      },
      neutral(r, g, b, out) {
        out = out || [0, 0, 0];
        neutralDecoded(r, g, b, decode(r), decode(g), decode(b), out);
        out[0] = clamp01(out[0]); out[1] = clamp01(out[1]); out[2] = clamp01(out[2]);
        return out;
      },
    };
  }

  /** N^3 lattice, red index fastest (the .cube order). Float32Array of length N^3 * 3. */
  function buildLut(params, profileId, N) {
    const tr = makeTransform(params, profileId);
    const dec = new Float64Array(N);
    const code = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      code[i] = i / (N - 1);
      dec[i] = tr.decode(code[i]);
    }
    const data = new Float32Array(N * N * N * 3);
    const out = [0, 0, 0];
    let k = 0;
    for (let b = 0; b < N; b++) {
      for (let g = 0; g < N; g++) {
        for (let r = 0; r < N; r++) {
          tr.evalDecoded(code[r], code[g], code[b], dec[r], dec[g], dec[b], out);
          data[k++] = out[0];
          data[k++] = out[1];
          data[k++] = out[2];
        }
      }
    }
    return data;
  }
  function buildNeutralLut(profileId, N) {
    return buildLut(defaultParams(), profileId, N);
  }

  /** Trilinear lookup in a LUT built by buildLut (used for CPU previews). */
  function sampleLut(data, N, r, g, b, out) {
    const n1 = N - 1;
    const fr = clamp01(r) * n1, fg = clamp01(g) * n1, fb = clamp01(b) * n1;
    let r0 = fr | 0, g0 = fg | 0, b0 = fb | 0;
    if (r0 >= n1) r0 = n1 - 1;
    if (g0 >= n1) g0 = n1 - 1;
    if (b0 >= n1) b0 = n1 - 1;
    const tr = fr - r0, tg = fg - g0, tb = fb - b0;
    const sR = 3, sG = 3 * N, sB = 3 * N * N;
    const base = r0 * sR + g0 * sG + b0 * sB;
    for (let c = 0; c < 3; c++) {
      const i = base + c;
      const c000 = data[i], c100 = data[i + sR], c010 = data[i + sG], c110 = data[i + sR + sG];
      const c001 = data[i + sB], c101 = data[i + sR + sB], c011 = data[i + sG + sB], c111 = data[i + sR + sG + sB];
      const c00 = c000 + (c100 - c000) * tr, c10 = c010 + (c110 - c010) * tr;
      const c01 = c001 + (c101 - c001) * tr, c11 = c011 + (c111 - c011) * tr;
      const c0 = c00 + (c10 - c00) * tg, c1 = c01 + (c11 - c01) * tg;
      out[c] = c0 + (c1 - c0) * tb;
    }
    return out;
  }

  /** Simulates an Apple Log frame from an ordinary (display-referred) image pixel. */
  function displayToAppleLog(r, g, b, out) {
    out = out || [0, 0, 0];
    const x0 = toneInv(BASE_TONE, Math.pow(clamp01(r), GAMMA));
    const x1 = toneInv(BASE_TONE, Math.pow(clamp01(g), GAMMA));
    const x2 = toneInv(BASE_TONE, Math.pow(clamp01(b), GAMMA));
    const v = mulVec(M709_2020, x0, x1, x2);
    out[0] = linearToAppleLog(v[0]);
    out[1] = linearToAppleLog(v[1]);
    out[2] = linearToAppleLog(v[2]);
    return out;
  }

  /** Scene luminance (stops from mid grey) of an input pixel, for zone picking. */
  function inputStops(r, g, b, profileId) {
    const tr = makeTransform(defaultParams(), profileId);
    const R = tr.decode(r), G = tr.decode(g), B = tr.decode(b);
    let x, y, z;
    if (profileId === 'applelog') {
      const v = mulVec(M2020_709, R, G, B);
      x = v[0]; y = v[1]; z = v[2];
    } else { x = R; y = G; z = B; }
    const Y = LR * x + LG * y + LB * z;
    return Math.log2(Math.max(Y, 1e-6) / MID_GREY);
  }
  function zoneForStops(u) {
    const wS = 1 - smoothstep(-5, 0.5, u), wH = smoothstep(-0.5, 5, u), wM = Math.exp((-u * u) / 8);
    if (wS >= wM && wS >= wH) return 'shadows';
    if (wH >= wM) return 'highlights';
    return 'midtones';
  }
  /** OKLab hue (deg) and relative chroma of an output (display) colour, for the colour picker. */
  function bandForDisplay(r, g, b) {
    const lab = [0, 0, 0];
    linToOklab(Math.pow(clamp01(r), GAMMA), Math.pow(clamp01(g), GAMMA), Math.pow(clamp01(b), GAMMA), lab);
    const C = Math.hypot(lab[1], lab[2]);
    let h = (Math.atan2(lab[2], lab[1]) * 180) / Math.PI;
    if (h < 0) h += 360;
    let best = 0, bestD = 1e9;
    BANDS.forEach((band, i) => {
      let d = Math.abs(h - band.hue);
      d = Math.min(d, 360 - d);
      if (d < bestD) { bestD = d; best = i; }
    });
    return { band: best, hue: h, chroma: C / Math.max(lab[0], 1e-6) };
  }

  // ------------------------------------------------------------------ .cube
  function asciiTitle(name) {
    const s = String(name == null ? '' : name)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^\x20-\x7E]/g, '').replace(/"/g, "'").replace(/\s+/g, ' ').trim();
    return s.slice(0, 60) || 'Teinte';
  }
  function fileSlug(name) {
    return asciiTitle(name).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'Teinte';
  }
  function cubeFileName(name, profileId, N) {
    return fileSlug(name) + '_' + (PROFILES[profileId] || PROFILES.rec709).short + '_' + N + '.cube';
  }
  function cubeText(data, N, opts) {
    opts = opts || {};
    const title = asciiTitle(opts.title);
    const prof = PROFILES[opts.profile] || PROFILES.rec709;
    const n = N * N * N;
    const lines = new Array(n + 4);
    lines[0] = '# Teinte LUT Lab - ' + title;
    lines[1] = '# Input: ' + prof.input + ' | Output: Rec.709 gamma 2.4';
    lines[2] = 'TITLE "' + title + '"';
    lines[3] = 'LUT_3D_SIZE ' + N;
    for (let i = 0, k = 0; i < n; i++, k += 3) {
      lines[i + 4] = clamp01(data[k]).toFixed(6) + ' ' + clamp01(data[k + 1]).toFixed(6) + ' ' + clamp01(data[k + 2]).toFixed(6);
    }
    return lines.join('\n') + '\n';
  }
  function parseCube(text) {
    let N = 0;
    const vals = [];
    let title = '';
    const lines = String(text).split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line[0] === '#') continue;
      if (/^TITLE\s/.test(line)) { title = line.replace(/^TITLE\s+"?|"?$/g, ''); continue; }
      if (/^LUT_3D_SIZE\s/.test(line)) { N = parseInt(line.split(/\s+/)[1], 10); continue; }
      if (/^(DOMAIN_MIN|DOMAIN_MAX|LUT_1D_SIZE|LUT_3D_INPUT_RANGE)/.test(line)) continue;
      const parts = line.split(/\s+/).map(Number);
      if (parts.length === 3 && parts.every(Number.isFinite)) vals.push(parts[0], parts[1], parts[2]);
      else throw new Error('Ligne invalide : ' + line.slice(0, 40));
    }
    if (!N || vals.length !== N * N * N * 3) throw new Error('Taille de LUT incohérente');
    return { N, title, data: Float32Array.from(vals) };
  }

  // ------------------------------------------------------------------ zip (store or deflate-raw)
  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function toBytes(data) {
    if (data instanceof Uint8Array) return data;
    return new TextEncoder().encode(String(data));
  }
  function dosDateTime(d) {
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    return { time, date };
  }
  /** entries: [{name, data(Uint8Array|string), deflated?: Uint8Array}] -> Uint8Array zip */
  function zipEntries(entries, when) {
    const { time, date } = dosDateTime(when || new Date());
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const e of entries) {
      const raw = toBytes(e.data);
      const body = e.deflated || raw;
      const method = e.deflated ? 8 : 0;
      const name = enc.encode(e.name);
      const crc = crc32(raw);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);
      lh.setUint16(4, 20, true);
      lh.setUint16(6, 0, true);
      lh.setUint16(8, method, true);
      lh.setUint16(10, time, true);
      lh.setUint16(12, date, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, body.length, true);
      lh.setUint32(22, raw.length, true);
      lh.setUint16(26, name.length, true);
      lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, body);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);
      ch.setUint16(4, 20, true);
      ch.setUint16(6, 20, true);
      ch.setUint16(8, 0, true);
      ch.setUint16(10, method, true);
      ch.setUint16(12, time, true);
      ch.setUint16(14, date, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, body.length, true);
      ch.setUint32(24, raw.length, true);
      ch.setUint16(28, name.length, true);
      ch.setUint16(30, 0, true);
      ch.setUint16(32, 0, true);
      ch.setUint16(34, 0, true);
      ch.setUint16(36, 0, true);
      ch.setUint32(38, 0, true);
      ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + body.length;
    }
    const cdSize = central.reduce((s, a) => s + a.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(4, 0, true);
    end.setUint16(6, 0, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);
    end.setUint16(20, 0, true);
    const all = parts.concat(central, [new Uint8Array(end.buffer)]);
    const total = all.reduce((s, a) => s + a.length, 0);
    const outBytes = new Uint8Array(total);
    let p = 0;
    for (const a of all) { outBytes.set(a, p); p += a.length; }
    return outBytes;
  }
  async function deflateRaw(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      const cs = new CompressionStream('deflate-raw');
      const stream = new Blob([bytes]).stream().pipeThrough(cs);
      const buf = await new Response(stream).arrayBuffer();
      return new Uint8Array(buf);
    } catch (e) {
      return null;
    }
  }
  /** Zip with deflate when the platform can compress, plain storage otherwise. */
  async function makeZip(files, when) {
    const entries = [];
    for (const f of files) {
      const raw = toBytes(f.data);
      const deflated = raw.length > 256 ? await deflateRaw(raw) : null;
      entries.push({ name: f.name, data: raw, deflated: deflated && deflated.length < raw.length ? deflated : null });
    }
    return zipEntries(entries, when);
  }

  // ------------------------------------------------------------------ looks
  function makeLook(id, name, tagline, o) {
    const p = defaultParams();
    for (const k in SCALARS) if (o[k] != null) p[k] = o[k];
    if (o.wheels) {
      for (const z of ZONES) {
        if (o.wheels[z]) p.wheels[z] = wheelFromHue(o.wheels[z][0], o.wheels[z][1], o.wheels[z][2]);
      }
    }
    if (o.mixer) {
      for (const bandId in o.mixer) {
        const i = BANDS.findIndex((b) => b.id === bandId);
        if (i < 0) continue;
        const m = o.mixer[bandId];
        if (m.hue != null) p.mixer.hue[i] = m.hue;
        if (m.sat != null) p.mixer.sat[i] = m.sat;
        if (m.lum != null) p.mixer.lum[i] = m.lum;
      }
    }
    if (o.curves) for (const ch in o.curves) p.curves[ch] = o.curves[ch].slice();
    return { id, name, tagline, params: sanitizeParams(p) };
  }
  const PRESETS = [
    makeLook('neutre', 'Neutre', 'Conversion propre, aucun effet', {}),
    makeLook('teal-orange', 'Teal & Orange', 'Peaux chaudes, ombres sarcelle', {
      contrast: 0.22, saturation: 0.08, vibrance: 0.2,
      wheels: { shadows: [190, 0.55], midtones: [28, 0.14], highlights: [35, 0.42] },
      mixer: { orange: { sat: 0.18 }, green: { hue: 0.45, sat: -0.35 }, aqua: { hue: 0.15, sat: 0.15 }, blue: { hue: -0.35 } },
    }),
    makeLook('heure-doree', 'Heure dorée', 'Soleil bas, lumière de miel', {
      temperature: 0.42, tint: 0.08, contrast: 0.1, saturation: 0.08, blacks: 0.12,
      wheels: { shadows: [20, 0.22], highlights: [42, 0.36] },
      mixer: { orange: { sat: 0.15, lum: 0.1 }, blue: { sat: -0.25 } },
    }),
    makeLook('nordique', 'Nordique', 'Froid, calme et désaturé', {
      temperature: -0.32, saturation: -0.35, contrast: 0.12, blacks: 0.12,
      wheels: { shadows: [205, 0.35], highlights: [195, 0.15] },
      mixer: { green: { sat: -0.3 }, orange: { sat: -0.15 } },
    }),
    makeLook('bleach', 'Bleach Bypass', 'Argentique dur et métallique', {
      saturation: -0.55, contrast: 0.55, whites: 0.12, blacks: -0.25, vibrance: -0.15,
      wheels: { shadows: [200, 0.12] },
    }),
    makeLook('pellicule-70', 'Pellicule 70s', 'Noirs laiteux, verts passés', {
      blacks: 0.48, contrast: -0.08, whites: -0.25, temperature: 0.16, saturation: -0.15,
      wheels: { shadows: [165, 0.32], highlights: [50, 0.34] },
      mixer: { green: { hue: -0.3, sat: -0.25 }, blue: { hue: -0.2, sat: -0.2 } },
      curves: { master: [0, 0.23, 0.5, 0.76, 0.98] },
    }),
    makeLook('noir', 'Noir', 'Noir et blanc profond', {
      saturation: -1, contrast: 0.45, blacks: -0.2,
      mixer: { red: { lum: 0.15 }, orange: { lum: 0.2 }, blue: { lum: -0.3 } },
    }),
    makeLook('neon', 'Néon', 'Nuit électrique, magenta et cyan', {
      temperature: -0.2, tint: 0.3, contrast: 0.35, saturation: 0.25,
      wheels: { shadows: [255, 0.6], highlights: [305, 0.38] },
      mixer: { aqua: { sat: 0.3 }, blue: { hue: 0.2 }, purple: { sat: 0.25 } },
    }),
    makeLook('pastel', 'Pastel', 'Doux, lumineux, aérien', {
      exposure: 0.25, contrast: -0.35, blacks: 0.32, highlights: -0.2, saturation: -0.12, vibrance: 0.18,
      wheels: { shadows: [200, 0.2], highlights: [330, 0.22] },
    }),
    makeLook('foret', 'Forêt sombre', 'Verts profonds et mystérieux', {
      exposure: -0.25, contrast: 0.25, temperature: -0.08, saturation: -0.1, blacks: 0.1,
      wheels: { shadows: [165, 0.35], highlights: [45, 0.2] },
      mixer: { green: { hue: 0.35, sat: -0.2, lum: -0.25 }, yellow: { hue: -0.3, sat: -0.2 }, orange: { sat: 0.1 } },
    }),
    makeLook('desert', 'Désert', 'Chaleur sèche, ciel délavé', {
      temperature: 0.36, exposure: 0.12, contrast: 0.16, blacks: 0.08,
      wheels: { highlights: [40, 0.3], midtones: [30, 0.1] },
      mixer: { orange: { sat: 0.2 }, blue: { sat: -0.35, lum: 0.1 }, aqua: { sat: -0.2 } },
    }),
    makeLook('cinema', 'Cinéma', 'Peaux riches, ombres froides', {
      contrast: 0.3, saturation: 0.12, vibrance: 0.1,
      wheels: { shadows: [205, 0.36], midtones: [32, 0.12], highlights: [45, 0.25] },
      mixer: { red: { sat: 0.1 }, green: { hue: 0.15, sat: -0.2 } },
    }),
    makeLook('nuit-americaine', 'Nuit américaine', 'Le jour devient la nuit', {
      exposure: -1.3, temperature: -0.6, saturation: -0.4, contrast: 0.2,
      wheels: { shadows: [225, 0.5], highlights: [210, 0.2] },
    }),
    makeLook('sepia', 'Sépia', 'Monochrome chaud', {
      saturation: -1, contrast: 0.2, blacks: 0.15,
      wheels: { shadows: [25, 0.35], midtones: [35, 0.3], highlights: [45, 0.25] },
    }),
  ];

  const NAME_NOUNS = ['Aube', 'Brume', 'Néon', 'Velours', 'Ambre', 'Givre', 'Mirage', 'Rivage', 'Écho', 'Orage',
    'Lagune', 'Cendre', 'Comète', 'Dune', 'Saphir', 'Nacre', 'Lueur', 'Horizon', 'Pellicule', 'Boulevard',
    'Lagon', 'Soleil', 'Minuit', 'Aurore', 'Corail', 'Safari', 'Ruban', 'Prisme', 'Rétro', 'Marée'];
  const NAME_ADJ = ['électrique', 'magnétique', 'sauvage', 'mélancolique', 'solaire', 'lunaire', 'polaire',
    'nostalgique', 'onirique', 'cosmique', 'fauve', 'pâle', 'céleste', 'mystique', 'tranquille', 'rebelle',
    'sublime', 'insolite', 'hypnotique', 'botanique', 'atlantique', 'nordique', 'tropique', 'magique', 'rose'];

  /** A random but harmonious look. rng: () => [0,1). */
  function randomLook(rng) {
    rng = rng || Math.random;
    const R = (a, b) => a + (b - a) * rng();
    const pick = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
    const p = defaultParams();
    const base = R(0, 360);
    const scheme = pick(['complementary', 'complementary', 'analogous', 'split', 'triad']);
    let hHi;
    if (scheme === 'complementary') hHi = base + 180 + R(-25, 25);
    else if (scheme === 'analogous') hHi = base + R(25, 55) * (rng() < 0.5 ? -1 : 1);
    else if (scheme === 'split') hHi = base + 180 + R(30, 50) * (rng() < 0.5 ? -1 : 1);
    else hHi = base + 120 * (rng() < 0.5 ? -1 : 1);
    p.wheels.shadows = wheelFromHue(base, R(0.22, 0.62), R(-0.15, 0.1));
    p.wheels.highlights = wheelFromHue(hHi, R(0.15, 0.5), R(-0.1, 0.12));
    if (rng() < 0.55) p.wheels.midtones = wheelFromHue(rng() < 0.5 ? hHi : base, R(0.05, 0.22), 0);
    p.contrast = R(-0.3, 0.5);
    p.temperature = R(-0.3, 0.3);
    p.tint = R(-0.12, 0.12);
    const mono = rng() < 0.1;
    p.saturation = mono ? -1 : R(-0.45, 0.25);
    p.vibrance = mono ? 0 : R(-0.1, 0.3);
    const b = rng();
    p.blacks = b < 0.45 ? R(0.08, 0.45) : b < 0.6 ? R(-0.3, -0.08) : 0;
    p.highlights = R(-0.3, 0.1);
    p.shadows = R(-0.1, 0.25);
    if (!mono) {
      for (let n = 0; n < 2; n++) {
        const i = Math.floor(rng() * 8) % 8;
        p.mixer.hue[i] = R(-0.4, 0.4);
        p.mixer.sat[i] = R(-0.4, 0.3);
      }
    }
    const name = pick(NAME_NOUNS) + ' ' + pick(NAME_ADJ);
    return { id: 'random', name, tagline: 'Généré au hasard', params: sanitizeParams(p) };
  }

  /** Maps the compact JSON a language model is asked for onto full parameters. */
  function paramsFromDescription(obj) {
    const o = obj && typeof obj === 'object' ? obj : {};
    const p = defaultParams();
    for (const k of Object.keys(SCALARS)) if (k !== 'intensity' && o[k] != null) p[k] = num(o[k], 0);
    const zoneKeys = { shadows: 'shadowsColor', midtones: 'midtonesColor', highlights: 'highlightsColor' };
    for (const z of ZONES) {
      const w = o[zoneKeys[z]];
      if (w && typeof w === 'object') p.wheels[z] = wheelFromHue(num(w.hue, 0), num(w.amount, 0), num(w.lum, 0));
    }
    const colors = o.colors && typeof o.colors === 'object' ? o.colors : {};
    BANDS.forEach((band, i) => {
      const c = colors[band.id];
      if (!c || typeof c !== 'object') return;
      p.mixer.hue[i] = num(c.hue, 0);
      p.mixer.sat[i] = num(c.sat, 0);
      p.mixer.lum[i] = num(c.lum, 0);
    });
    return sanitizeParams(p);
  }

  const api = {
    version: '1.0.0',
    SCALARS, ZONES, BANDS, CURVE_X, CHANNELS, PROFILES, PRESETS,
    constants: { MID_GREY, MID_CODE, GAMMA, BASE_CONTRAST, BASE_WHITE, WHEEL_MAX },
    baseTone: BASE_TONE,
    matrices: { M709_2020, M2020_709, M709_XYZ, transpose3 },
    clamp, clamp01, smoothstep,
    appleLogToLinear, linearToAppleLog, makeTone, toneFwd, toneInv,
    linToOklab, oklabToLin, wbMatrix,
    defaultParams, sanitizeParams, lerpParams, paramsEqual,
    curveSlopes, curveAt, buildCurveTable, isIdentityCurve,
    wheelStops, wheelFromHue, hueOfWheel,
    makeTransform, buildLut, buildNeutralLut, sampleLut,
    displayToAppleLog, inputStops, zoneForStops, bandForDisplay,
    asciiTitle, fileSlug, cubeFileName, cubeText, parseCube,
    crc32, zipEntries, makeZip,
    randomLook, paramsFromDescription,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.TeinteEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
